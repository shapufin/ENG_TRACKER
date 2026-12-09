import { Suspense, useEffect, useState, type ComponentType } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { getPluginComponent } from "@/plugins";
import { PrintDocument } from "./PrintDocument";
import {
  corePrintBodies,
  pluginPrintBodies,
  type PrintBody,
  type PrintBodyProps,
} from "./printBodies";
import { failReport } from "./useReportReady";
import "./print.css";

type TicketRequest = {
  promise: Promise<unknown>;
  controller: AbortController;
  subscribers: number;
};

const ticketRequests = new Map<string, TicketRequest>();

function subscribeToTicket(token: string) {
  let request = ticketRequests.get(token);
  if (!request) {
    const controller = new AbortController();
    const query = new URLSearchParams({ token });
    const promise: Promise<unknown> = fetch(`/api/exports/data/?${query}`, {
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    }).then((response) => {
      if (!response.ok) throw new Error("Report data could not be loaded.");
      return response.json();
    });
    request = { promise, controller, subscribers: 0 };
    ticketRequests.set(token, request);
  }

  const entry = request;
  entry.subscribers++;
  return {
    promise: entry.promise,
    release() {
      entry.subscribers--;
      // React replays effects synchronously in StrictMode. Keep the ticket
      // request alive through that replay and drop its payload on real unmount.
      queueMicrotask(() => {
        if (entry.subscribers !== 0) return;
        ticketRequests.delete(token);
        entry.controller.abort();
      });
    },
  };
}

function resolvePrintBody(route: string): PrintBody | null {
  if (Object.hasOwn(corePrintBodies, route)) return corePrintBodies[route];
  if (!Object.hasOwn(pluginPrintBodies, route)) return null;
  const { plugin, component, landscape } = pluginPrintBodies[route];
  const Body = getPluginComponent(plugin, component);
  return Body ? { Body, landscape } : null;
}

function ReadyBody({
  Body,
  payload,
  onReady,
}: PrintBodyProps & {
  Body: ComponentType<PrintBodyProps>;
  onReady: (ready: boolean) => void;
}) {
  useEffect(() => {
    onReady(true);
  }, [onReady]);
  return <Body payload={payload} />;
}

function TicketReport({ token, Body, landscape }: PrintBody & { token: string }) {
  const [result, setResult] = useState<{ payload: unknown } | { error: string }>();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    const request = subscribeToTicket(token);
    void request.promise.then(
      (payload) => {
        if (active) setResult({ payload });
      },
      () => {
        if (active) setResult({ error: "Report data could not be loaded." });
      }
    );
    return () => {
      active = false;
      request.release();
    };
  }, [token]);

  if (result && "error" in result) failReport(result.error);

  return (
    <PrintDocument ready={ready} landscape={landscape}>
      <Suspense fallback={null}>
        {result && "payload" in result && (
          <ReadyBody Body={Body} payload={result.payload} onReady={setReady} />
        )}
      </Suspense>
    </PrintDocument>
  );
}

export function ExportRoute() {
  const { route = "" } = useParams();
  const [search] = useSearchParams();
  const token = search.get("token");
  if (!token) failReport("Report ticket is missing.");

  const printBody = resolvePrintBody(route);
  if (!printBody) failReport("Report type is unavailable.");
  return <TicketReport key={JSON.stringify([route, token])} token={token} {...printBody} />;
}
