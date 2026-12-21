function copyText(text, statusEl, okMsg) {
  function done() {
    statusEl.textContent = okMsg;
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, function () {
      statusEl.textContent = "自动复制失败，请长按文本框复制";
    });
  } else statusEl.textContent = "请长按文本框复制";
}
function downloadTextFile(name, text, mime) {
  var blob = new Blob([text], { type: mime || "text/plain;charset=utf-8" });
  var url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function () {
    URL.revokeObjectURL(url);
  }, 4000);
}

export { copyText, downloadTextFile };
