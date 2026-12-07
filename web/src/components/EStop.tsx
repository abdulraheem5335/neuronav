import { useEffect } from "react";
import { api } from "../lib/api";

/** Always-visible emergency stop. Sends over HTTP *and* the WebSocket; the space bar triggers it too.
 *  The physical kill switch and the firmware watchdog remain the primary safety layers. */
export default function EStop({ send, latched }: { send: (m: unknown) => void; latched: boolean }) {
  const fire = () => {
    send({ type: "estop" });
    api.estop().catch(() => undefined);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.code === "Space" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        e.preventDefault();
        fire();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <button onClick={fire}
      className={`w-full rounded-xl border-4 py-4 text-2xl font-black tracking-widest shadow-lg transition
        ${latched ? "border-red-300 bg-red-800 animate-pulse" : "border-red-900 bg-red-600 hover:bg-red-500 active:scale-[0.98]"}`}>
      {latched ? "E-STOP LATCHED" : "E-STOP"}
      <div className="text-xs font-normal tracking-normal">space bar</div>
    </button>
  );
}
