import fs from "node:fs";
import path, { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const LOCAL_SAVE_ROOTS = {
  assignment: {
    root: "H:\\조제실 총괄\\업무분장및근무표\\업무분장",
    formatYearFolder: (year: number) => `${year}`
  },
  schedule: {
    root: "H:\\조제실 총괄\\업무분장및근무표\\근무표\\자동화",
    formatYearFolder: (year: number) => `${year}년`
  },
  leaveForm: {
    root: "H:\\조제실 총괄\\업무분장및근무표\\근무표\\자동화\\휴가원",
    formatYearFolder: (year: number) => `${year}년`
  }
} as const;

function localAutoSavePlugin(): Plugin {
  return {
    name: "pharmacy-local-autosave-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.method !== "POST" || req.url !== "/api/local-save") {
          return next();
        }
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString("utf-8")) as {
              target?: "assignment" | "schedule" | "leaveForm";
              year?: number;
              subFolder?: string;
              filename?: string;
              base64?: string;
            };
            const target = body.target;
            const year = Number(body.year);
            const filename = body.filename ? path.basename(body.filename) : "";
            const subFolder = body.subFolder ? path.basename(body.subFolder) : "";
            if (!target || !(target in LOCAL_SAVE_ROOTS) || !Number.isInteger(year) || year < 2000 || year > 2100 || !filename || !body.base64) {
              res.statusCode = 400;
              res.end(JSON.stringify({ ok: false, error: "Invalid save payload" }));
              return;
            }
            const config = LOCAL_SAVE_ROOTS[target];
            const rootDir = config.root;
            if (!fs.existsSync(path.dirname(rootDir)) && !fs.existsSync(rootDir)) {
              res.statusCode = 503;
              res.end(JSON.stringify({ ok: false, error: "Target drive unavailable" }));
              return;
            }
            const yearFolderName = config.formatYearFolder(year);
            const targetDir = subFolder
              ? path.join(rootDir, yearFolderName, subFolder)
              : path.join(rootDir, yearFolderName);
            fs.mkdirSync(targetDir, { recursive: true });
            const fullPath = path.join(targetDir, filename);
            fs.writeFileSync(fullPath, Buffer.from(body.base64, "base64"));
            res.end(
              JSON.stringify({
                ok: true,
                fullPath,
                folderLabel: targetDir,
                yearFolderName,
                filename
              })
            );
          } catch (err) {
            res.statusCode = 500;
            res.end(JSON.stringify({ ok: false, error: String(err) }));
          }
        });
      });
    }
  };
}

export default defineConfig({
  plugins: [react(), localAutoSavePlugin()],
  base: "./",
  build: {
    rollupOptions: {
      // ExcelJS가 앱 본문을 다시 참조하지 않도록 공통 변환 코드만 분리한다.
      output: {
        manualChunks(id) {
          if (id.includes("commonjsHelpers.js")) return "commonjs-helpers";
        }
      },
      input: {
        main: resolve(__dirname, "index.html"),
        portal: resolve(__dirname, "p/index.html")
      }
    }
  }
});
