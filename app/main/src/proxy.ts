import type { Server } from "http";
import { app, net, session } from "electron";
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import type { Logger } from "./RemoteLogger";
import {
  TradeRequestQueue,
  type TradeReply,
} from "../../shared/trade-request-queue";

const PROXY_HOSTS = [
  { host: "www.pathofexile.com", official: true },
  { host: "ru.pathofexile.com", official: true },
  { host: "pathofexile.tw", official: true },
  { host: "poe.kakaogames.com", official: true },
  { host: "jp.pathofexile.com", official: true },
  { host: "de.pathofexile.com", official: true },
  { host: "es.pathofexile.com", official: true },
  { host: "br.pathofexile.com", official: true },
  { host: "fr.pathofexile.com", official: true },
  { host: "th.pathofexile.com", official: true },
  { host: "poe.ninja", official: false },
  { host: "www.poeprices.info", official: false },
  // me :)
  { host: "api.exiledexchange2.dev", official: false },
];

// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class HttpProxy {
  constructor(server: Server, logger: Logger) {
    const cooldownFile=join(app.getPath('userData'),'trade-cooldown.json');
    let cooldownUntil:number|undefined;
    try{const state=JSON.parse(readFileSync(cooldownFile,'utf8'));if(state.version===1&&Number.isFinite(state.until)&&state.until>Date.now())cooldownUntil=state.until;}catch{}
    const trades = new TradeRequestQueue(undefined,{cooldownUntil,onCooldown:until=>{
      try{writeFileSync(cooldownFile+'.tmp',JSON.stringify({version:1,until}),'utf8');renameSync(cooldownFile+'.tmp',cooldownFile);}catch{logger.write('Could not preserve the trade cooldown across restarts.');}
    }});
    session.defaultSession.cookies.on("changed", (_event, cookie) => {
      if (
        PROXY_HOSTS.some(
          (h) =>
            h.official &&
            cookie.domain &&
            h.host.endsWith(cookie.domain.replace(/^\./, "")),
        )
      )
        trades.clearCache();
    });
    server.addListener("request", (req, res) => {
      if (!req.url?.startsWith("/proxy/")) return;
      const host = req.url.split("/", 3)[2];

      const official = PROXY_HOSTS.find(
        (entry) => entry.host === host,
      )?.official;
      if (official === undefined) return req.destroy();

      for (const key in req.headers) {
        if (
          key.startsWith("sec-") ||
          key === "host" ||
          key === "origin" ||
          key === "content-length"
        ) {
          // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
          delete req.headers[key];
        }
      }

      const target = new URL("https://" + req.url.slice("/proxy/".length));
      if (
        official &&
        /^\/api\/trade2\/(search|fetch|exchange)(?:\/|$)/.test(target.pathname)
      ) {
        const ageHeader=req.headers['x-tembrune-max-age'];
        const cacheMaxAge=ageHeader==null?5*60000:Math.max(0,Math.min(5*60000,Number(ageHeader)||0));
        delete req.headers['x-tembrune-max-age'];
        const controller = new AbortController();
        res.once("close", () => controller.abort());
        void (async () => {
          const chunks: Buffer[] = [];
          let length = 0;
          for await (const chunk of req) {
            const bytes = Buffer.from(chunk);
            length += bytes.length;
            if (length > 1024 * 1024)
              throw new Error("Trade query is too large");
            chunks.push(bytes);
          }
          const body = Buffer.concat(chunks),
            endpoint = host + ":" + target.pathname.split("/")[3];
          const key = JSON.stringify([
            req.method,
            target.href,
            req.headers.authorization,
            body.toString("base64"),
          ]);
          const reply = await trades.request(
            key,
            endpoint,
            (signal) =>
              new Promise<TradeReply>((resolve, reject) => {
                const upstream = net.request({
                  url: target.href,
                  method: req.method,
                  headers: {
                    ...req.headers,
                    "user-agent": app.userAgentFallback,
                  },
                  useSessionCookies: true,
                  referrerPolicy: "no-referrer-when-downgrade",
                });
                const abort = () => upstream.abort();
                signal.addEventListener("abort", abort, { once: true });
                const cleanup = () =>
                  signal.removeEventListener("abort", abort);
                upstream.on("response", (response) => {
                  const parts: Buffer[] = [];
                  response.on("data", (chunk) =>
                    parts.push(Buffer.from(chunk)),
                  );
                  response.on("end", () => {
                    cleanup();
                    const headers = { ...response.headers };
                    delete headers["content-encoding"];
                    delete headers["content-length"];
                    resolve({
                      status: response.statusCode,
                      headers,
                      body: Buffer.concat(parts),
                    });
                  });
                  response.on("error", (error) => {
                    cleanup();
                    reject(error);
                  });
                });
                upstream.on("error", (error) => {
                  cleanup();
                  reject(error);
                });
                upstream.on("abort", () => {
                  cleanup();
                  reject(new DOMException("Cancelled", "AbortError"));
                });
                if (signal.aborted) {
                  abort();
                  return;
                }
                if (body.length) upstream.write(body);
                upstream.end();
              }),
            controller.signal,
            cacheMaxAge,
          );
          if (res.destroyed) return;
          res.writeHead(reply.status, reply.headers);
          res.end(reply.body);
        })().catch((error) => {
          if (!controller.signal.aborted)
            logger.write(`error [trade queue] ${(error as Error).message}`);
          if (!res.destroyed) res.destroy();
        });
        return;
      }

      const proxyReq = net.request({
        url: "https://" + req.url.slice("/proxy/".length),
        method: req.method,
        headers: {
          ...req.headers,
          "user-agent": app.userAgentFallback,
        },
        useSessionCookies: true,
        referrerPolicy: "no-referrer-when-downgrade",
      });
      proxyReq.addListener("response", (proxyRes) => {
        try {
          const resHeaders = { ...proxyRes.headers };
          delete resHeaders["content-encoding"];
          res.writeHead(
            proxyRes.statusCode,
            proxyRes.statusMessage,
            resHeaders,
          );
          (proxyRes as unknown as NodeJS.ReadableStream).pipe(res);
        } catch (error) {
          logger.write(`error [proxy] ${(error as Error).message} (${host})`);
          res.destroy();
        }
      });
      proxyReq.addListener("error", (err) => {
        logger.write(`error [proxy] ${err.message} (${host})`);
        res.destroy(err);
      });

      req.pipe(proxyReq as unknown as NodeJS.WritableStream);
    });
    session.defaultSession.webRequest.onHeadersReceived((details, next) => {
      // Cloudflare sets cookies with Partitioned attribute, however `net.request` API
      // doesn't provide a way to specify partition key, so we simply remove it.
      const cookies = details.responseHeaders?.["set-cookie"];
      if (cookies) {
        details.responseHeaders!["set-cookie"] = cookies.map((cookie) => {
          return cookie
            .split(";")
            .filter((part) => part.trim().toLowerCase() !== "partitioned")
            .join(";");
        });
      }
      next({ responseHeaders: details.responseHeaders });
    });
  }
}
