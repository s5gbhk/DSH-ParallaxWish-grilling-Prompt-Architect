#!/usr/bin/env node
/**
 * scripts/check-licenses.mjs — P0 许可守卫
 * 在仓库根运行：node scripts/check-licenses.mjs
 * 逐项打印 [PASS] / [FAIL] <检查名>: <详情>；任一失败退出码 1。
 * Node >= 20，ESM，无第三方依赖。
 */
import { createHash } from "node:crypto";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(process.cwd());

/** 规范化文本：去 UTF-8 BOM，CRLF 与孤立 CR 统一为 LF。 */
export function normalizeLf(text) {
  let s = String(text);
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  return s.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

/** LF 规范化后的 SHA-256（小写 hex），按 UTF-8 编码取字节。 */
export function sha256Normalized(text) {
  return createHash("sha256")
    .update(Buffer.from(normalizeLf(text), "utf8"))
    .digest("hex");
}

const LICENSE_TXTS = [
  "MIT-MattPocock.txt",
  "MIT-ParallaxWish.txt",
  "MIT-Project.txt",
  "PolyForm-Noncommercial-1.0.0.txt",
];
const EXPECTED_LICENSES_DIR = new Set([...LICENSE_TXTS, "SHA256SUMS"]);

const LICENSE_OF = {
  "dsh-parallax-wish": "LICENSES/MIT-ParallaxWish.txt",
  "prompt-architect": "LICENSES/PolyForm-Noncommercial-1.0.0.txt",
  "mattpocock-skills": "LICENSES/MIT-MattPocock.txt",
};
const REFERENCE_IDS = ["hoodoos-grill-me", "billion-context"];

const results = [];
function record(name, ok, detail) {
  results.push({ ok });
  console.log(ok ? `[PASS] ${name}` : `[FAIL] ${name}: ${detail}`);
}

function readNorm(rel) {
  return normalizeLf(readFileSync(join(ROOT, rel), "utf8"));
}

function main() {
  // 1. 存在性
  {
    const required = [
      "LICENSE",
      "LICENSES/MIT-ParallaxWish.txt",
      "LICENSES/MIT-MattPocock.txt",
      "LICENSES/MIT-Project.txt",
      "LICENSES/PolyForm-Noncommercial-1.0.0.txt",
      "LICENSES/SHA256SUMS",
      "THIRD_PARTY_NOTICES.md",
      "upstream.lock.json",
    ];
    const missing = required.filter((p) => !existsSync(join(ROOT, p)));
    record("files-exist", missing.length === 0, `missing: ${missing.join(", ")}`);
  }

  // 2. LICENSES/ 目录恰含 4 个 .txt + SHA256SUMS；文件名不得含参考项目标识
  {
    let extras = [];
    let banned = [];
    let error = null;
    try {
      const entries = readdirSync(join(ROOT, "LICENSES"));
      extras = entries.filter((e) => !EXPECTED_LICENSES_DIR.has(e));
      banned = entries.filter((e) => /grill-me|billion|hoodoos/i.test(e));
    } catch (e) {
      error = e.message;
    }
    const ok = error === null && extras.length === 0 && banned.length === 0;
    record(
      "licenses-dir-contents",
      ok,
      error !== null
        ? `cannot list LICENSES/: ${error}`
        : `extras: [${extras.join(", ")}]; banned-name files: [${banned.join(", ")}]`
    );
  }

  // 3. SHA256SUMS 与 4 个许可文件的 LF 规范化哈希一致
  {
    let sums = {};
    let error = null;
    try {
      const text = readNorm("LICENSES/SHA256SUMS");
      for (const line of text.split("\n")) {
        const t = line.trim();
        if (t === "" || t.startsWith("#")) continue;
        const m = t.match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
        if (!m) {
          error = `unparseable line in SHA256SUMS: ${JSON.stringify(line)}`;
          break;
        }
        sums[m[2].trim()] = m[1].toLowerCase();
      }
    } catch (e) {
      error = e.message;
    }
    const problems = [];
    if (error !== null) {
      problems.push(error);
    } else {
      const extraEntries = Object.keys(sums).filter((f) => !LICENSE_TXTS.includes(f));
      if (extraEntries.length > 0) problems.push(`unexpected entries: ${extraEntries.join(", ")}`);
      const notListed = LICENSE_TXTS.filter((f) => !(f in sums));
      if (notListed.length > 0) problems.push(`not listed: ${notListed.join(", ")}`);
      for (const [file, expected] of Object.entries(sums)) {
        if (!LICENSE_TXTS.includes(file)) continue;
        try {
          const actual = sha256Normalized(readFileSync(join(ROOT, "LICENSES", file), "utf8"));
          if (actual !== expected) problems.push(`${file}: SHA256SUMS=${expected} actual=${actual}`);
        } catch (e) {
          problems.push(`${file}: unreadable (${e.message})`);
        }
      }
    }
    record("sha256sums-match", problems.length === 0, problems.join("; "));
  }

  // 4. upstream.lock.json 的 licenseFile / licenseSha256 映射
  {
    let problems = [];
    let lock = null;
    try {
      lock = JSON.parse(readNorm("upstream.lock.json"));
    } catch (e) {
      problems.push(`cannot parse upstream.lock.json: ${e.message}`);
    }
    if (lock !== null) {
      const ups = new Map((Array.isArray(lock.upstreams) ? lock.upstreams : []).map((u) => [u.id, u]));
      for (const [id, licensePath] of Object.entries(LICENSE_OF)) {
        const u = ups.get(id);
        if (!u) {
          problems.push(`${id}: entry missing`);
          continue;
        }
        if (u.licenseFile !== licensePath) {
          problems.push(`${id}: licenseFile=${JSON.stringify(u.licenseFile)} expected ${licensePath}`);
          continue;
        }
        try {
          const actual = sha256Normalized(readFileSync(join(ROOT, licensePath), "utf8"));
          if (u.licenseSha256 !== actual) {
            problems.push(`${id}: lock licenseSha256=${u.licenseSha256} actual=${actual}`);
          }
        } catch (e) {
          problems.push(`${id}: cannot read ${licensePath}: ${e.message}`);
        }
      }
      for (const id of REFERENCE_IDS) {
        const u = ups.get(id);
        if (!u) {
          problems.push(`${id}: entry missing`);
          continue;
        }
        if (u.licenseFile !== null) {
          problems.push(`${id}: licenseFile must be null, got ${JSON.stringify(u.licenseFile)}`);
        }
      }
    }
    record("lock-license-mapping", problems.length === 0, problems.join("; "));
  }

  // 5. 许可文件内容标记
  {
    const problems = [];
    const markersByFile = [
      ["LICENSES/MIT-ParallaxWish.txt", ["Copyright (c) 2026 dsh-parallax contributors", "Permission is hereby granted, free of charge"]],
      ["LICENSES/MIT-MattPocock.txt", ["Copyright (c) 2026 Matt Pocock", "Permission is hereby granted, free of charge"]],
      ["LICENSES/MIT-Project.txt", ["Copyright (c) 2026 dsh-parallax-architect contributors", "Permission is hereby granted, free of charge"]],
      ["LICENSES/PolyForm-Noncommercial-1.0.0.txt", ["Required Notice: Copyright (c) 2026 misakadengdeng", "Noncommercial"]],
    ];
    for (const [file, markers] of markersByFile) {
      let text = null;
      try {
        text = readNorm(file);
      } catch {
        problems.push(`${file}: unreadable`);
        continue;
      }
      for (const mk of markers) {
        if (!text.includes(mk)) problems.push(`${file}: missing ${JSON.stringify(mk)}`);
      }
    }
    record("license-content-markers", problems.length === 0, problems.join("; "));
  }

  // 6. THIRD_PARTY_NOTICES.md 内容标记
  {
    let text = null;
    try {
      text = readNorm("THIRD_PARTY_NOTICES.md");
    } catch {
      text = null;
    }
    if (text === null) {
      record("notices-content-markers", false, "THIRD_PARTY_NOTICES.md unreadable");
    } else {
      const markers = [
        "Copyright (c) 2026 dsh-parallax contributors",
        "Copyright (c) 2026 Matt Pocock",
        "Copyright (c) 2026 dsh-parallax-architect contributors",
        "Required Notice: Copyright (c) 2026 misakadengdeng",
        "Copyright (c) 2026 hoodoos",
        "Copyright (c) 2026 ranxianglei",
        "未在本仓库复制其代码或正文",
        "LICENSES/MIT-ParallaxWish.txt",
        "LICENSES/MIT-MattPocock.txt",
        "LICENSES/MIT-Project.txt",
        "LICENSES/PolyForm-Noncommercial-1.0.0.txt",
      ];
      const missing = markers.filter((mk) => !text.includes(mk));
      record("notices-content-markers", missing.length === 0, `missing: ${missing.join(" | ")}`);
    }
  }

  // 7. package.json 的 license 字段
  {
    let problems = [];
    try {
      const raw = readNorm("package.json");
      const pkg = JSON.parse(raw);
      if (pkg.license !== "SEE LICENSE IN LICENSE") {
        problems.push(`license field = ${JSON.stringify(pkg.license)} expected "SEE LICENSE IN LICENSE"`);
      }
      if (/"license"\s*:\s*"MIT"/.test(raw)) {
        problems.push(`raw package.json contains "license": "MIT"`);
      }
    } catch (e) {
      problems.push(`cannot read/parse package.json: ${e.message}`);
    }
    record("package-json-license", problems.length === 0, problems.join("; "));
  }

  // 8. 根 LICENSE 总声明标记
  {
    let text = null;
    try {
      text = readNorm("LICENSE");
    } catch {
      text = null;
    }
    if (text === null) {
      record("root-license-statement", false, "LICENSE unreadable");
    } else {
      const markers = ["PolyForm Noncommercial", "非商业", "LICENSES/"];
      const missing = markers.filter((mk) => !text.includes(mk));
      record("root-license-statement", missing.length === 0, `missing: ${missing.join(" | ")}`);
    }
  }

  const failed = results.filter((r) => !r.ok).length;
  const passed = results.length - failed;
  console.log(`\ncheck-licenses summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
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
