import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

const [apk, previousApk, commit, notes, output] = process.argv.slice(2);
const aapt = process.env.AAPT;
const apksigner = process.env.APKSIGNER;
if (!apk || !previousApk || !output || !aapt || !apksigner) {
  throw new Error(
    '用法：AAPT=<路径> APKSIGNER=<路径> node scripts/package-tv-update.mjs <已签名新版APK> <上版正式APK> <源码提交> "<更新说明>" <输出updates目录>',
  );
}
assert.match(commit || "", /^[0-9a-f]{40}$/, "请提供完整源码提交 SHA");
assert.ok(notes && notes.length <= 600 && !/[\u0000-\u001f\u007f]/.test(notes), "更新说明需为一行");

function apkInfo(file) {
  const metadata = execFileSync(aapt, ["dump", "badging", file], { encoding: "utf8" });
  const identity = metadata.match(/^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m);
  assert.ok(identity, "无法读取 APK 版本");
  assert.equal(identity[1], "home.haohaochang.tv", "APK 包名不属于好好唱正式版");
  assert.doesNotMatch(metadata, /^application-debuggable\s*$/m, "正式升级渠道不能发布调试包");
  const report = execFileSync(apksigner, ["verify", "--print-certs", file], { encoding: "utf8" });
  const signers = [...report.matchAll(/^Signer #\d+ certificate SHA-256 digest: ([0-9a-f]{64})$/gm)]
    .map((match) => match[1])
    .sort();
  assert.ok(signers.length, "没有可验证的 APK 签名");
  return { applicationId: identity[1], versionCode: Number(identity[2]), version: identity[3], signers };
}

const next = apkInfo(apk);
const previous = apkInfo(previousApk);
const gradle = readFileSync(new URL("../android/app/build.gradle", import.meta.url), "utf8");
assert.match(next.version, /^\d+\.\d+\.\d+(?:\.\d+)?$/);
assert.equal(next.version, gradle.match(/versionName '([^']+)'/)?.[1]);
assert.equal(next.versionCode, Number(gradle.match(/versionCode (\d+)/)?.[1]));
assert.ok(next.versionCode > previous.versionCode, "新版 versionCode 必须递增");
assert.deepEqual(next.signers, previous.signers, "与上一正式版的签名不一致");
const size = statSync(apk).size;
assert.ok(size > 0 && size <= 256 * 1024 * 1024, "APK 文件大小超出升级限制");
const sha256 = createHash("sha256").update(readFileSync(apk)).digest("hex");
const name = "haohaochang-tv-v" + next.version + ".apk";
const details = {
  version: next.version,
  versionCode: next.versionCode,
  commit,
  applicationId: next.applicationId,
  debuggable: false,
  size,
  sha256,
  notes,
};
const manifest = Object.entries(details).map(([key, value]) => key + "=" + value).join("\n") + "\n";

const target = resolve(output);
assert.ok(!existsSync(target), "输出目录已存在，请使用新目录避免覆盖版本文件");
mkdirSync(dirname(target), { recursive: true });
const staging = mkdtempSync(join(dirname(target), ".tv-update-"));
try {
  const versionDir = join(staging, "v" + next.version);
  const latestDir = join(staging, "latest");
  mkdirSync(versionDir);
  mkdirSync(latestDir);
  copyFileSync(apk, join(versionDir, name));
  writeFileSync(join(versionDir, "SHA256SUMS.txt"), sha256 + "  " + name + "\n");
  writeFileSync(join(versionDir, "BUILD_INFO.txt"), manifest);
  writeFileSync(join(latestDir, "BUILD_INFO.txt"), manifest);
  renameSync(staging, target);
} finally {
  rmSync(staging, { force: true, recursive: true });
}
console.log(JSON.stringify({ ...details, signerSha256: next.signers, path: target }, null, 2));
