// Portable counterpart to android/build.ps1. No Gradle project or daemon required.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const windows = process.platform === "win32";
const ext = windows ? ".exe" : "";
const env = process.env;
const sdk = [
  env.ANDROID_HOME, env.ANDROID_SDK_ROOT,
  env.LOCALAPPDATA && join(env.LOCALAPPDATA, "Android", "Sdk"),
  env["ProgramFiles(x86)"] && join(env["ProgramFiles(x86)"], "Android", "android-sdk"),
  join(homedir(), "Library", "Android", "sdk"), join(homedir(), "Android", "Sdk")
].find(path => path && existsSync(join(path, "platforms/android-36/android.jar")) &&
  existsSync(join(path, "build-tools/36.0.0/aapt2" + ext)));
if (!sdk) throw new Error("需要 Android SDK Platform 36 和 Build Tools 36.0.0。请设置 ANDROID_HOME 或使用云端打包。");
const tools = resolve(sdk, "build-tools/36.0.0");
const platform = resolve(sdk, "platforms/android-36/android.jar");
const android = join(root, "android");
const web = join(root, "dist/index.html");
const output = join(root, "dist");
const signed = !!env.STAR_ANDROID_KEYSTORE;
if ((signed && !env.STAR_APK_SECRET) || (!signed && (env.STAR_APK_SECRET || env.STAR_ANDROID_ALIAS))) {
  throw new Error("请同时配置 STAR_ANDROID_KEYSTORE 和 STAR_APK_SECRET，或移除签名参数生成预览包。");
}
if (signed && !existsSync(env.STAR_ANDROID_KEYSTORE)) throw new Error("找不到指定的安卓签名文件。");

const work = mkdtempSync(join(tmpdir(), "star-android-"));
const run = (file, ...args) => execFileSync(file, args, { cwd: work, stdio: "inherit" });
const jdk = command => env.JAVA_HOME ? resolve(env.JAVA_HOME, "bin", command + ext) : command;
const tool = name => join(tools, name + ext);
const alias = env.STAR_ANDROID_ALIAS || "preview";
const key = signed ? resolve(env.STAR_ANDROID_KEYSTORE) : join(work, "preview.p12");

try {
  for (const dir of ["assets", "classes", "dex"]) mkdirSync(join(work, dir));
  copyFileSync(web, join(work, "assets/index.html"));
  let manifest = readFileSync(join(android, "AndroidManifest.xml"), "utf8");
  if (!signed) {
    // A disposable test build cannot replace installations signed by the team.
    manifest = manifest.replace('package="io.github.victororangemuse.starbadminton.lan"',
      'package="io.github.victororangemuse.starbadminton.lan.preview"')
      .replace('android:label="星星羽毛球·联机"', 'android:label="星星羽毛球·预览"');
    if (!manifest.includes('.lan.preview"')) throw new Error("未设置独立的预览包名");
    console.log("临时签名预览包，与原联机版分开安装。更新预览包时可能需要先卸载。");
  }
  writeFileSync(join(work, "AndroidManifest.xml"), manifest);
  run(tool("aapt2"), "compile", "--dir", join(android, "res"), "-o", "res.zip");
  run(tool("aapt2"), "link", "-o", "base.apk", "-I", platform,
    "--manifest", "AndroidManifest.xml", "-A", "assets", "res.zip");
  run(jdk("javac"), "-encoding", "UTF-8", "-source", "8", "-target", "8",
    "-bootclasspath", join(tools, "core-lambda-stubs.jar") + delimiter + platform, "-d", "classes",
    join(android, "src/GameActivity.java"), join(android, "src/LanServer.java"));
  run(jdk("jar"), "cf", "classes.jar", "-C", "classes", ".");
  run(jdk("java"), "-cp", join(tools, "lib/d8.jar"), "com.android.tools.r8.D8",
    "--release", "--min-api", "26", "--lib", platform, "--output", "dex", "classes.jar");
  run(jdk("jar"), "uf", "base.apk", "-C", "dex", "classes.dex");
  run(tool("zipalign"), "-f", "4", "base.apk", "aligned.apk");
  if (!signed) {
    env.STAR_APK_SECRET = randomBytes(32).toString("hex");
    run(jdk("keytool"), "-genkeypair", "-keystore", key, "-storetype", "PKCS12",
      "-storepass:env", "STAR_APK_SECRET", "-alias", alias, "-keyalg", "RSA", "-keysize", "2048",
      "-validity", "365", "-dname", "CN=Star Badminton Local Preview");
  }
  const signer = join(tools, "lib/apksigner.jar");
  run(jdk("java"), "-jar", signer, "sign", "--ks", key, "--ks-key-alias", alias,
    "--ks-pass", "env:STAR_APK_SECRET", "--key-pass", "env:STAR_APK_SECRET",
    "--v4-signing-enabled", "false", "--out", "signed.apk", "aligned.apk");
  run(tool("zipalign"), "-c", "4", "signed.apk");
  run(jdk("java"), "-jar", signer, "verify", "--verbose", "signed.apk");
  // A missing archive entry must not pass by reading the source staging file.
  unlinkSync(join(work, "assets/index.html"));
  run(jdk("jar"), "xf", "signed.apk", "assets/index.html");
  if (!readFileSync(join(work, "assets/index.html")).equals(readFileSync(web))) throw new Error("APK 内的网页版本不一致");
  const apk = join(output, signed ? "StarBadminton-Android.apk" : "StarBadminton-Preview.apk");
  copyFileSync(join(work, "signed.apk"), apk);
  console.log(apk);
} finally {
  delete env.STAR_APK_SECRET;
  rmSync(work, {recursive:true, force:true});
}
