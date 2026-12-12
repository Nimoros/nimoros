import { request } from "node:https";
import { isIP } from "node:net";
import { pinnedDestination } from "../server/notification-transport";
import type { Capability } from "./broker-config";

export type BrokerTransport = (capability: Readonly<Capability>, credential: string | undefined, signal: AbortSignal) => Promise<number>;

export const sendBrokerRequest: BrokerTransport = async (capability, credential, signal) => {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
  deadline.throwIfAborted();
  const url = new URL(capability.url);
  const address = await pinnedDestination(url);
  deadline.throwIfAborted();
  return new Promise<number>((resolve, reject) => {
    const headers: Record<string,string> = { Host: url.host, "User-Agent": "NIMOROS-runtime/1", Accept: "*/*" };
    if (credential !== undefined) headers.Authorization = "Bearer " + credential;
    const req = request({ hostname: address, family: isIP(address), servername:url.hostname, port:443,
      method:capability.method, path:url.pathname, headers, rejectUnauthorized:true, minVersion:"TLSv1.2",
      maxHeaderSize:8192, signal:deadline, agent:false,
    }, response => {
      // Never parse, buffer, relay or follow the response body or headers.
      const status = response.statusCode || 0;
      response.destroy();
      if (status < 200 || status > 599 || (status >= 300 && status < 400)) reject(new Error("Response unavailable."));
      else resolve(status);
    });
    req.on("error", () => reject(new Error("Broker request unavailable.")));
    req.end();
  });
};
