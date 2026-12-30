(() => {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const all = selector => Array.from(document.querySelectorAll(selector));
  const header = $(".top");
  const menu = $(".menu");

  function showMenu(open) {
    header.classList.toggle("open", open);
    menu.setAttribute("aria-expanded", String(open));
    menu.setAttribute("aria-label", open ? "关闭导航" : "打开导航");
  }
  menu.onclick = event => {
    const opening = !header.classList.contains("open");
    showMenu(opening);
    if (opening && event.detail === 0) nav[0].focus();
  };
  document.addEventListener("click", event => {
    if (!menu.contains(event.target)) showMenu(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && header.classList.contains("open")) {
      showMenu(false);
      menu.focus();
    }
  });
  header.addEventListener("focusout", event => {
    if (event.relatedTarget && !header.contains(event.relatedTarget)) showMenu(false);
  });
  matchMedia("(max-width:950px)").addEventListener("change", () => showMenu(false));
  const nav = all("nav a");
  const sections = nav.map(link => $(link.hash));
  function scrollState() {
    header.classList.toggle("solid", window.scrollY > 36);
    const index = Math.ceil(scrollY + innerHeight) >= document.body.scrollHeight - 4 ? sections.length - 1 :
      sections.reduce((last, section, i) => section.getBoundingClientRect().top < innerHeight * .35 ? i : last, 0);
    nav.forEach((link, i) => {
      if (i === index) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  }
  window.addEventListener("scroll", scrollState, { passive: true });
  window.addEventListener("resize", scrollState);
  scrollState();

  for (const [key, panels] of [["scene", "[data-view]"], ["device", ".lessons"]]) {
    const buttons = all("[data-" + key + "]");
    const views = all(panels);
    for (const button of buttons) button.onclick = () => {
      buttons.forEach(b => b.setAttribute("aria-pressed", String(b === button)));
      views.forEach(view => { view.hidden = (view.dataset.view || view.id) !== button.dataset[key]; });
    };
  }
  if (matchMedia("(pointer: coarse)").matches) $('[data-device="mobile"]').click();

  const video = $("#reel");
  const play = $(".big-play");
  const chapters = all("[data-time]");
  video.controls = false;
  function playFrom(start) {
    // Set the default start position even if the browser has not fetched metadata yet.
    video.currentTime = start;
    video.play().catch(() => {
      if (!video.paused) return;
      video.controls = true;
      play.hidden = true;
    });
  }
  play.onclick = () => playFrom(0);
  $("[data-watch]").onclick = event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    playFrom(0);
  };
  chapters.forEach(button => {
    button.onclick = () => playFrom(Number(button.dataset.time));
  });
  video.addEventListener("play", () => { video.controls = true; play.hidden = true; });
  video.addEventListener("timeupdate", () => {
    const active = chapters.filter(button => video.currentTime >= Number(button.dataset.time)).pop();
    for (const button of chapters) {
      if (button === active) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    }
  });
  video.addEventListener("ended", () => {
    video.controls = false;
    play.hidden = false;
    chapters.forEach(button => button.removeAttribute("aria-current"));
  });
  // Stop when a viewer leaves the reel. Starting another section never starts playback.
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting && !video.paused && !document.fullscreenElement && !document.pictureInPictureElement) video.pause();
    }).observe(video);
  }
})();
