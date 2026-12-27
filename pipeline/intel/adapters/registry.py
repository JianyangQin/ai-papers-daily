from __future__ import annotations

from pipeline.intel.adapters.base import BaseAdapter
from pipeline.intel.adapters.ccf_ddl_adapter import CcfDdlAdapter
from pipeline.intel.adapters.chaspark_adapter import ChasparkAdapter
from pipeline.intel.adapters.html_list_adapter import HtmlListAdapter
from pipeline.intel.adapters.rss_adapter import RssAdapter
from pipeline.intel.adapters.search_adapter import SearchAdapter
from pipeline.intel.adapters.twitter_adapter import TwitterAdapter
from pipeline.intel.adapters.xhs_adapter import XhsAdapter

_ADAPTERS: dict[str, BaseAdapter] = {
    "rss": RssAdapter(),
    "html_list": HtmlListAdapter(),
    "chaspark": ChasparkAdapter(),
    "ccf_ddl": CcfDdlAdapter(),
    "web_search": SearchAdapter(),
    "twitter": TwitterAdapter(),
    "xhs": XhsAdapter(),
}


def register_adapter(adapter: BaseAdapter) -> None:
    _ADAPTERS[adapter.name] = adapter


def get_adapter(name: str) -> BaseAdapter | None:
    return _ADAPTERS.get(name)


def list_registered_adapters() -> list[str]:
    return sorted(_ADAPTERS.keys())
