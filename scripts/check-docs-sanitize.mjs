#!/usr/bin/env node
// scripts/check-docs-sanitize.mjs — P0 文档脱敏守卫
// 在仓库根运行：node scripts/check-docs-sanitize.mjs
// 扫描（存在才扫）：README*.md、THIRD_PARTY_NOTICES.md、LICENSE、docs/ 与 skills/ 下递归的全部 .md。
// 排除：scripts/、.github/、node_modules/ 下的文件（扫描集合本身不含这些目录）。
// 命中输出 file:line: [rule] <行(截断120字)>；任一命中或回执模板断言失败则退出码 1。
// local-username 规则不在源码里硬编码任何用户名：运行时取 os.userInfo().username，
// 可用环境变量 SANITIZE_LOCAL_USERNAME 覆盖（为空则跳过该规则）。
// Node >= 20，ESM，无第三方依赖。
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { userInfo } from "node:os";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(process.cwd());

function localUsername() {
  const fromEnv = (process.env.SANITIZE_LOCAL_USERNAME ?? "").trim();
  if (fromEnv) return fromEnv;
  try {
    return userInfo().username.trim();
  } catch {
    return "";
  }
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const LOCAL_USER = localUsername();
const LOCAL_USER_RE = LOCAL_USER
  ? new RegExp(
      `Users[\\\\/]${escapeRegExp(LOCAL_USER)}\\b|${escapeRegExp(LOCAL_USER)}[\\\\/]\\.dsh\\b|~${escapeRegExp(LOCAL_USER)}\\b`,
      "g"
    )
  : null;

const RULES = [
  ["win-user-path", /[A-Za-z]:[\\/]+Users[\\/]+(?![<%])[^"'\s<>|]+/g],
  ["unix-user-path", /(?<![\w<>])\/(?:Users|home)\/(?![<%])[A-Za-z0-9_.-]+\//g],
  ...(LOCAL_USER_RE ? [["local-username", LOCAL_USER_RE]] : []),
  ["file-url", /file:\/\/\/?[A-Za-z]:/g],
  [
    "private-ip-url",
    /https?:\/\/(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/g,
  ],
  ["gh-token", /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g],
  ["github-pat", /github_pat_[A-Za-z0-9_]{20,}/g],
  ["sk-key", /\bsk-[A-Za-z0-9]{20,}\b/g],
  ["aws-key", /\bAKIA[0-9A-Z]{16}\b/g],
  ["private-key-block", /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g],
  [
    "assigned-secret",
    /(?:password|passwd|secret|api[_-]?key|access[_-]?token|token)\s*[:=]\s*["']?[A-Za-z0-9_+/=-]{16,}/gi,
  ],
];

function collectTargets() {
  const files = [];
  const pushFile = (p) => {
    try {
      if (statSync(p).isFile()) files.push(p);
    } catch {
      /* vanished between listing and stat — ignore */
    }
  };

  let rootEntries = [];
  try {
    rootEntries = readdirSync(ROOT);
  } catch {
    /* unreadable root: fixed-name targets below still attempted */
  }
  for (const name of rootEntries) {
    if (/^README.*\.md$/i.test(name)) pushFile(join(ROOT, name));
  }
  pushFile(join(ROOT, "THIRD_PARTY_NOTICES.md"));
  pushFile(join(ROOT, "LICENSE"));

  const walkMd = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === "node_modules" || e.name === ".git") continue;
        walkMd(p);
      } else if (e.isFile() && e.name.toLowerCase().endsWith(".md")) {
        pushFile(p);
      }
    }
  };
  for (const dir of ["docs", "skills"]) {
    const base = join(ROOT, dir);
    if (existsSync(base)) walkMd(base);
  }
  return files;
}

function main() {
  let hits = 0;
  let hitFiles = 0;
  let scanErrors = 0;
  const targets = collectTargets();

  for (const file of targets) {
    const rel = file.slice(ROOT.length + 1).split(sep).join("/");
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch (e) {
      console.log(`[FAIL] scan-error: ${rel}: ${e.message}`);
      scanErrors += 1;
      continue;
    }
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const lines = text.split(/\r\n|\r|\n/);
    let fileHits = 0;
    lines.forEach((line, idx) => {
      for (const [name, re] of RULES) {
        re.lastIndex = 0;
        if (re.test(line)) {
          const shown = line.length > 120 ? line.slice(0, 120) : line;
          console.log(`${rel}:${idx + 1}: [${name}] ${shown}`);
          hits += 1;
          fileHits += 1;
        }
      }
    });
    if (fileHits > 0) hitFiles += 1;
  }

  // 附加断言：docs/COMMISSION.md 必须存在且含 "## 附录 C" 与 "执行回执"
  let receiptOk = true;
  const commission = join(ROOT, "docs", "COMMISSION.md");
  if (!existsSync(commission)) {
    console.log(`[FAIL] receipt-template: docs/COMMISSION.md missing (pending lead)`);
    receiptOk = false;
  } else {
    let text;
    try {
      text = readFileSync(commission, "utf8");
    } catch (e) {
      console.log(`[FAIL] receipt-template: docs/COMMISSION.md unreadable: ${e.message}`);
      text = null;
    }
    if (text !== null) {
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      const missing = [];
      if (!text.includes("## 附录 C")) missing.push("'## 附录 C'");
      if (!text.includes("执行回执")) missing.push("'执行回执'");
      if (missing.length > 0) {
        console.log(`[FAIL] receipt-template: docs/COMMISSION.md missing ${missing.join(" and ")}`);
        receiptOk = false;
      } else {
        console.log(`[PASS] receipt-template: docs/COMMISSION.md has '## 附录 C' and '执行回执'`);
      }
    } else {
      receiptOk = false;
    }
  }

  console.log(
    `\ncheck-docs-sanitize summary: scanned ${targets.length} file(s), ${hits} hit(s) in ${hitFiles} file(s), ${scanErrors} scan error(s); receipt-template ${receiptOk ? "PASS" : "FAIL"}`
  );
  if (hits > 0 || scanErrors > 0 || !receiptOk) process.exit(1);
}

const isMain =
  process.argv[1] !== undefined &&
  (() => {
    try {
      return import.meta.url === pathToFileURL(process.argv[1]).href;
    } catch {
      return false;
    }
  })();

if (isMain) main();
