document.addEventListener("DOMContentLoaded", function () {
  const tocLinks = document.querySelectorAll(".md-sidebar--secondary .md-nav__link");
  tocLinks.forEach((link) => {
    link.setAttribute("title", link.textContent ? link.textContent.trim() : "");
  });
});
