import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { prepare } from "./prepare.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const sdk = process.env.ANDROID_HOME || resolve(root, "../../.android-tools");
// Support both the SDK Manager layout and Google's standalone ZIP layout.
const tools = process.env.ANDROID_BUILD_TOOLS || (existsSync(join(sdk, "android-15/lib/d8.jar"))
  ? join(sdk, "android-15") : join(sdk, "build-tools/35.0.1"));
const platform = process.env.ANDROID_JAR || (existsSync(join(sdk, "android-35/android.jar"))
  ? join(sdk, "android-35/android.jar") : join(sdk, "platforms/android-35/android.jar"));
const portableJdk = existsSync(sdk) && readdirSync(sdk).find(name => name.startsWith("jdk-17.") && existsSync(join(sdk, name, "bin")));
const javaHome = process.env.JAVA_HOME || (portableJdk && join(sdk, portableJdk));
const java = name => javaHome ? join(javaHome, "bin", name) : name;
const signing = join(root, "signing");
const output = join(root, "dist");
const apk = join(output, "Ameibao-Kitchen.apk");
for (const dir of [signing, output, join(root, "build")]) mkdirSync(dir, { recursive: true, mode: 0o700 });
const work = mkdtempSync(join(root, "build/apk-"));

function run(file, ...args) {
  execFileSync(file, args, { cwd: work, stdio: "inherit", windowsHide: true });
}

try {
  console.log("Preparing offline assets...");
  prepare(join(work, "assets"));
  cpSync(join(root, "res"), join(work, "res"), { recursive: true });
  mkdirSync(join(work, "res/drawable-nodpi"));
  cpSync(join(root, "../public/icons/icon-512.png"), join(work, "res/drawable-nodpi/kitchen.png"));
  const aapt = join(tools, "aapt2");
  run(aapt, "compile", "--dir", "res", "-o", "resources.zip");
  run(aapt, "link", "-I", platform, "--manifest", join(root, "AndroidManifest.xml"),
    "-o", "base.apk", "resources.zip");
  // Windows aapt2 -A can put literal backslashes in nested asset names.
  // jar creates portable slash-separated entries for AssetManager.
  run(java("jar"), "uf", "base.apk", "assets");

  console.log("Compiling Android app...");
  const sources = readdirSync(join(root, "src")).filter(n => n.endsWith(".java")).map(n => join(root, "src", n));
  run(java("javac"), "--release", "8", "-encoding", "UTF-8", "-classpath", platform, "-d", "classes", ...sources);
  run(java("jar"), "cf", "classes.jar", "-C", "classes", ".");
  run(java("java"), "-cp", join(tools, "lib/d8.jar"), "com.android.tools.r8.D8",
    "--release", "--lib", platform, "--min-api", "26", "--output", ".", "classes.jar");
  run(join(tools, "aapt"), "add", "base.apk", "classes.dex");
  run(join(tools, "zipalign"), "-f", "4", "base.apk", "aligned.apk");

  const key = join(signing, "kitchen.p12");
  const password = join(signing, "password.txt");
  if (!existsSync(key)) {
    if (existsSync(apk)) throw Error("请先恢复原签名文件，避免丢失覆盖安装能力");
    if (!existsSync(password)) writeFileSync(password, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" });
    run(java("keytool"), "-genkeypair", "-keystore", key, "-storetype", "PKCS12",
      "-storepass:file", password, "-alias", "kitchen", "-keyalg", "RSA", "-keysize", "3072",
      "-validity", "10000", "-dname", "CN=Ameibao Kitchen");
  }
  const sign = (...args) => run(java("java"), "-jar", join(tools, "lib/apksigner.jar"), ...args);
  sign("sign", "--ks", key, "--ks-pass", "file:" + password, "--v4-signing-enabled", "false",
    "--out", "signed.apk", "aligned.apk");
  sign("verify", "--verbose", "--print-certs", "signed.apk");
  run(join(tools, "zipalign"), "-c", "4", "signed.apk");
  const entries = execFileSync(java("jar"), ["tf", "signed.apk"], { cwd: work, encoding: "utf8" }).split(/\r?\n/);
  const roomFiles = readdirSync(join(root, "../public/room")).map(name => "assets/room/" + name);
  if (entries.some(path => path.includes("\\")) ||
      !["assets/index.html", "assets/android/boot.js", "assets/js/app.js", "classes.dex", ...roomFiles].every(path => entries.includes(path))) {
    throw Error("APK 资源路径异常");
  }
  cpSync(join(work, "signed.apk"), apk);
  const sha = createHash("sha256").update(readFileSync(apk)).digest("hex");
  writeFileSync(apk + ".sha256", sha + "  Ameibao-Kitchen.apk\n");
  console.log("APK:", apk, "\nSHA-256:", sha);
} finally {
  rmSync(work, { recursive: true, force: true });
}
