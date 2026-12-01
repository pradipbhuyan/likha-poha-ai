import { useEffect, useRef, useState } from "react";
import { getNotifications } from "../api/adminOperations";
import { ADMIN_CONTROL_BY_TAB } from "../utils/adminNavigation";

export default function AdminOperationsNotifications() {
  const [state, setState] = useState({ loading: true, error: "", items: [] });
  const [refresh, setRefresh] = useState(0);
  const sequence = useRef(0);

  useEffect(() => {
    const timer = window.setInterval(() => setRefresh(value => value + 1), 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const requests = sequence;
    const id = ++requests.current;
    getNotifications()
      .then(data => {
        if (!data || data.success === false || data.error || !Array.isArray(data.notifications) ||
            data.notifications.some(item => !item || typeof item !== "object" || typeof item.message !== "string")) {
          throw new Error("Notification response unavailable or incomplete.");
        }
        if (id === requests.current) setState({ loading: false, error: "", items: data.notifications });
      })
      .catch(() => {
        if (id === requests.current) setState({ loading: false, error: "Unable to load notifications.", items: [] });
      });
    return () => { requests.current++; };
  }, [refresh]);

  function destination(tab) {
    if (!ADMIN_CONTROL_BY_TAB[tab]) return null;
    const url = new URL(window.location.href);
    url.searchParams.delete("adminPage");
    url.searchParams.set("tab", tab);
    return `${url.pathname}${url.search}${url.hash}`;
  }

  return (
    <section aria-label="Operations notifications" className="premium-section">
      <h3>Operations notifications</h3>
      <button type="button" disabled={state.loading} onClick={() => {
        setState({ loading: true, error: "", items: [] });
        setRefresh(value => value + 1);
      }}>Refresh notifications</button>
      {state.loading ? <p role="status">Loading notifications…</p> : state.error ? (
        <p role="alert">{state.error}</p>
      ) : state.items.length === 0 ? (
        <p>No notifications returned. This is not a comprehensive system health check.</p>
      ) : (
        <ul>{state.items.map((item, index) => {
          const href = destination(item.link_tab);
          return <li key={`${item.type || "notification"}-${index}`}>
            {item.message}{href && <> <a href={href}>Open related workspace</a></>}
          </li>;
        })}</ul>
      )}
    </section>
  );
}
