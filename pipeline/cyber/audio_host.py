from __future__ import annotations

from abc import ABC, abstractmethod
import os
from pathlib import Path
import shutil
import subprocess
import httpx

from pipeline.cyber.models import AudioArtifact

DEFAULT_RELEASE_TAG = "cyber-class-audio"


class AudioHost(ABC):
    """Pluggable audio hosting interface (GitHub Releases default; extensible to Cloudflare R2 / S3)."""

    @abstractmethod
    def upload(self, artifact: AudioArtifact) -> str:
        raise NotImplementedError


class GitHubReleaseAudioHost(AudioHost):
    """Uploads lesson MP3s to a fixed GitHub Release (zero Git repo bloat) and returns proxy URL."""

    def __init__(
        self,
        repo: str = "",
        site_base_url: str = "",
        release_tag: str = DEFAULT_RELEASE_TAG,
        github_token: str = "",
    ) -> None:
        self.repo = (repo or os.environ.get("GITHUB_REPO") or "JianyangQin/ai-papers-daily").strip()
        self.site_base_url = (
            site_base_url
            or os.environ.get("SITE_BASE_URL")
            or "https://ai-papers-daily.pages.dev"
        ).rstrip("/")
        self.release_tag = release_tag
        self.github_token = (github_token or os.environ.get("GITHUB_TOKEN") or "").strip()

    def build_public_url(self, filename: str) -> str:
        return f"{self.site_base_url}/media/cyber/{filename}"

    def _upload_via_gh_cli(self, artifact: AudioArtifact) -> None:
        env = dict(os.environ)
        if self.github_token:
            env["GH_TOKEN"] = self.github_token

        check = subprocess.run(
            ["gh", "release", "view", self.release_tag, "--repo", self.repo],
            capture_output=True,
            text=True,
            env=env,
            timeout=30,
        )
        if check.returncode != 0:
            create = subprocess.run(
                [
                    "gh",
                    "release",
                    "create",
                    self.release_tag,
                    "--repo",
                    self.repo,
                    "--title",
                    "Cybersecurity Classroom Audio Assets",
                    "--notes",
                    "Auto-hosted MP3 audio tracks for 🛡️ 网安课堂 (proxied via Cloudflare Worker /media/cyber/:filename).",
                ],
                capture_output=True,
                text=True,
                env=env,
                timeout=30,
            )
            if create.returncode != 0:
                raise RuntimeError(f"gh release create failed: {create.stderr.strip()[:200]}")

        up = subprocess.run(
            [
                "gh",
                "release",
                "upload",
                self.release_tag,
                str(artifact.local_path),
                "--repo",
                self.repo,
                "--clobber",
            ],
            capture_output=True,
            text=True,
            env=env,
            timeout=120,
        )
        if up.returncode != 0:
            raise RuntimeError(f"gh release upload failed: {up.stderr.strip()[:200]}")

    def _upload_via_rest_api(self, artifact: AudioArtifact) -> None:
        if not self.github_token:
            raise RuntimeError("Neither gh CLI nor GITHUB_TOKEN is available for Release upload")
        headers = {
            "Authorization": f"Bearer {self.github_token}",
            "Accept": "application/vnd.github+json",
        }
        with httpx.Client(timeout=60.0) as client:
            rel_resp = client.get(
                f"https://api.github.com/repos/{self.repo}/releases/tags/{self.release_tag}",
                headers=headers,
            )
            if rel_resp.status_code == 404:
                rel_resp = client.post(
                    f"https://api.github.com/repos/{self.repo}/releases",
                    headers=headers,
                    json={
                        "tag_name": self.release_tag,
                        "name": "Cybersecurity Classroom Audio Assets",
                        "body": "Auto-hosted MP3 audio tracks for 🛡️ 网安课堂.",
                    },
                )
            rel_resp.raise_for_status()
            rel = rel_resp.json()

            # Remove existing asset with same filename for idempotent re-upload
            for asset in rel.get("assets") or []:
                if asset.get("name") == artifact.filename and asset.get("id"):
                    client.delete(
                        f"https://api.github.com/repos/{self.repo}/releases/assets/{asset['id']}",
                        headers=headers,
                    )

            upload_url = str(rel["upload_url"]).split("{", 1)[0]
            data = artifact.local_path.read_bytes()
            up_resp = client.post(
                f"{upload_url}?name={artifact.filename}",
                headers={**headers, "Content-Type": "audio/mpeg"},
                content=data,
                timeout=120.0,
            )
            up_resp.raise_for_status()

    def upload(self, artifact: AudioArtifact) -> str:
        if shutil.which("gh"):
            self._upload_via_gh_cli(artifact)
        else:
            self._upload_via_rest_api(artifact)
        artifact.public_url = self.build_public_url(artifact.filename)
        return artifact.public_url
