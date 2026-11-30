export {};

const base = process.env.API_URL ?? "http://127.0.0.1:8787";
const mode = process.argv.includes("--lobby") ? "lobby" : "game";

const response = await fetch(`${base}/dev/seed`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ mode }),
});
const payload = await response.json();
if (!response.ok) {
  console.error(payload);
  process.exit(1);
}
console.log(JSON.stringify(payload, null, 2));
