// tools/twitch_check.mjs — канарчето за Twitch (ръчно, на живо). Тук е само чистата логика + дословното
// зареждане на twitchWorker от twitch_main.js срещу фалшив Twitch; живата част се пуска от човек.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, done } from "./_harness.mjs";
import { workerVerdict, playlistStats, playlistVerdict, loadTwitchWorker } from "../tools/twitch_check.mjs";

const W = (o) => ({ blob: true, ivs: false, ours: false, len: 98, ...o });
// worker-и
ok("plain has ivs + ext has our wrapper over ivs → ok", workerVerdict([W({ ivs: true }), W({})], [W({ ivs: true, ours: true })]).ok === true);
ok("the player no longer has amazon-ivs-wasmworker → fail, says Twitch changed the player",
  ((v) => !v.ok && /сменил плейъра/.test(v.why))(workerVerdict([W({}), W({})], [W({ ivs: true, ours: true })])));
ok("player intact but our wrapper is not applied → fail, says the wrapper", ((v) => !v.ok && /обвивка/.test(v.why))(workerVerdict([W({ ivs: true })], [W({ ivs: true })])));
ok("no workers at all → fail (never passes by silence)", workerVerdict([], []).ok === false && workerVerdict(undefined, undefined).ok === false);
ok("our blob without the ivs original → fail", workerVerdict([W({ ivs: true })], [W({ ours: true })]).ok === false);

// плейлисти (формата от tests/twitch.test.mjs)
const AD = ["#EXTM3U", "#EXT-X-VERSION:6", "#EXT-X-MEDIA-SEQUENCE:100",
  '#EXT-X-DATERANGE:ID="a",CLASS="twitch-stitched-ad",START-DATE="2026-10-25T13:46:08.260Z",DURATION=30.000',
  "#EXT-X-DISCONTINUITY", "#EXTINF:2.000,Amazon|1", "https://ads.example/a0.mp4",
  "#EXTINF:2.000,live", "https://video.example/s0.ts", "#EXT-X-TWITCH-PREFETCH:https://ads.example/next.mp4"].join("\n");
const CLEAN = ["#EXTM3U", "#EXT-X-VERSION:6", "#EXT-X-MEDIA-SEQUENCE:100", "#EXTINF:2.000,live", "https://video.example/s0.ts"].join("\n");
{
  const s = playlistStats(AD);
  ok("stats: stitched 1, non-live 1, live 1, seq 100", s.stitched >= 1 && s.nonLive === 1 && s.live === 1 && s.seq === "100");
  ok("an ad playlist cleaned → ok", ((v) => v.ad && v.ok)(playlistVerdict(AD, CLEAN)));
  ok("an ad left in the output → fail", ((v) => v.ad && !v.ok && /остана реклама/.test(v.why))(playlistVerdict(AD, AD)));
  ok("ad removed but no live segment left → fail", ((v) => v.ad && !v.ok && /живи сегменти/.test(v.why))(playlistVerdict(AD, "#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:5\n")));
  ok("a playlist without an ad → nothing tested (ad=false, not ok)", ((v) => !v.ad && !v.ok)(playlistVerdict(CLEAN, CLEAN)));
}

// twitchWorker от ИСТИНСКИЯ twitch_main.js, дословно, през фалшив fetch: master → media с реклама, без gql (404) →
// остава „рекламата махната от същия плейлист“ (strip) — същият път, който инструментът изпитва на живо.
{
  const src = readFileSync(join(ROOT, "twitch_main.js"), "utf8");
  const MASTER = ["#EXTM3U", '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="720p60",NAME="720p60",AUTOSELECT=YES,DEFAULT=YES',
    '#EXT-X-STREAM-INF:BANDWIDTH=3322199,RESOLUTION=1280x720,CODECS="avc1.4D401F,mp4a.40.2",VIDEO="720p60",FRAME-RATE=60.000',
    "https://use1.playlist.ttvnw.net/v1/playlist/abc720.m3u8"].join("\n");
  const fake = async (u) => {
    const url = String(u && u.url || u);
    if (/usher\.ttvnw\.net/.test(url)) return new Response(MASTER);
    if (/\/v1\/playlist\//.test(url)) return new Response(AD);
    return new Response("nope", { status: 404 });
  };
  const { CFG, fetch } = loadTwitchWorker(src, fake);
  ok("loadTwitchWorker: CFG from the real file (gql + public client id + player types)", CFG.gql === "https://gql.twitch.tv/gql" && /^[a-z0-9]{30}$/.test(CFG.cid) && CFG.types.length >= 2);
  ok("…and fetch is wrapped (not the original)", fetch !== fake);
  const usher = "https://usher.ttvnw.net/api/channel/hls/somechannel.m3u8?allow_source=true";
  await fetch(usher);
  const cleaned = await (await fetch("https://use1.playlist.ttvnw.net/v1/playlist/abc720.m3u8")).text();
  ok("the real worker takes the ad out of a live-shaped ad playlist (tool's verdict agrees)", playlistVerdict(AD, cleaned).ok === true && !/stitched-ad/.test(cleaned));
  let threw = false;
  try { loadTwitchWorker("nothing", fake); } catch { threw = true; }
  ok("a renamed/missing twitchWorker → throws (the tool must be updated, never silently skip)", threw);
}
done();
