import qr from "qrcode-generator";
import { writeClipboard } from "../platform/browser.ts";

export const panel = document.querySelector<HTMLDialogElement>("#lanRoom")!;
const statusText = panel.querySelector<HTMLElement>("#lanStatus")!;
const help = panel.querySelector<HTMLElement>("#lanHelp")!;
const address = panel.querySelector<HTMLElement>("#lanUrl")!;
const invitation = panel.querySelector<HTMLElement>("#lanInvite")!;
const copyButton = panel.querySelector<HTMLButtonElement>("#lanCopy")!;
const canvas = panel.querySelector<HTMLCanvasElement>("#lanQr")!;
export const ip = panel.querySelector<HTMLSelectElement>("#lanIp")!;
export const createButton = panel.querySelector<HTMLButtonElement>("#lanCreate")!;
export const readyButton = panel.querySelector<HTMLButtonElement>("#lanReady")!;
export const peers = panel.querySelector<HTMLElement>("#lanPeers")!;

copyButton.onclick = async () => {
  const url = address.textContent;
  if (!url) return;
  const copied = await writeClipboard(url);
  if (address.textContent !== url) return;
  copyButton.textContent = copied ? "已复制" : "请手动复制上方网址";
  if (!copied) window.getSelection()?.selectAllChildren(address);
};

export function hideInvitation() {
  invitation.hidden = canvas.hidden = true;
  address.textContent = "";
}

export function show(status: string, description: string) {
  statusText.textContent = status;
  help.textContent = description;
  if (!panel.open) panel.showModal();
}

export function resetPanel() {
  panel.close();
  hideInvitation();
  ip.replaceChildren();
  createButton.disabled = readyButton.disabled = ip.disabled = false;
  for (const element of [ip, readyButton, peers, createButton]) element.hidden = true;
}

export function showAddresses(ips: string[]) {
  ip.replaceChildren(...ips.map((value, index) => new Option(value, String(index))));
  ip.hidden = ips.length < 2;
  createButton.hidden = false;
  createButton.textContent = ips.length ? "创建房间" : "重新检测";
  show(ips.length ? "七分制单打" : "没有检测到局域网地址",
    "请连接同一 Wi-Fi 或手机热点，比赛时保持游戏在前台。" +
    (ips.length > 1 ? " 请选择好友所在网络的地址。" : ""));
}

export function showInvitation(url: string) {
  const code = qr(0, "M");
  code.addData(url);
  code.make();
  const n = code.getModuleCount(), k = 8;
  canvas.width = canvas.height = (n + 8) * k;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "black";
  for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) {
    if (code.isDark(row, col)) ctx.fillRect((col + 4) * k, (row + 4) * k, k, k);
  }
  address.textContent = url;
  copyButton.textContent = "复制网址";
  invitation.hidden = canvas.hidden = false;
  createButton.hidden = ip.hidden = true;
  show("等待好友加入", "请好友在同一网络下扫码，或在浏览器中打开下方网址。请勿公开房间码。");
}
