import { ImageResponse } from "next/og";

export const alt = "Engagement Intel: find the buyers in your X engagement";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The card shown when someone shares the app's link on X, Slack, iMessage and so on. */
export default function OpenGraphImage() {
  const chip = (label: string, bg: string, fg: string) => (
    <div style={{ display: "flex", padding: "6px 14px", borderRadius: 999, background: bg, color: fg, fontSize: 22, fontWeight: 600 }}>{label}</div>
  );
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "#15163a", color: "white" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 30, fontWeight: 600 }}>
          <div style={{ display: "flex", width: 48, height: 48, borderRadius: 12, background: "white", color: "#15163a", alignItems: "center", justifyContent: "center", fontSize: 30 }}>
            <svg width="30" height="30" viewBox="0 0 24 24" fill="#15163a">
              <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
            </svg>
          </div>
          Engagement Intel
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ fontSize: 68, fontWeight: 700, lineHeight: 1.05, letterSpacing: -1.5, maxWidth: 950 }}>Every post you write is a lead list. Now you can read it.</div>
          <div style={{ fontSize: 30, color: "rgba(255,255,255,0.72)" }}>Likes, replies, reposts, quotes and follows on X, scored against your ideal customer.</div>
        </div>
        <div style={{ display: "flex", gap: 12 }}>
          {chip("Qualified 94", "#ecfdf5", "#047857")}
          {chip("Replied", "#f0f9ff", "#0369a1")}
          {chip("Followed you", "#fffbeb", "#92400e")}
        </div>
      </div>
    ),
    size,
  );
}
