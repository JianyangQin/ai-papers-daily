(function setupRightTocTitles() {
  function enhanceToc() {
    const tocLinks = document.querySelectorAll(".md-sidebar--secondary .md-nav__link");
    tocLinks.forEach((link) => {
      link.setAttribute("title", link.textContent ? link.textContent.trim() : "");
    });
  }

  if (typeof document$ !== "undefined") {
    document$.subscribe(enhanceToc);
  } else {
    document.addEventListener("DOMContentLoaded", enhanceToc);
  }
})();
