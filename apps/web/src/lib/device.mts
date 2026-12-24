// The first match wins: Edge, Opera and Samsung Internet also say Chrome, and every one of them says Safari; Android also says Linux.
const BROWSERS: [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\/|OPiOS\//, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];
const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/CrOS/, "Chromebook"],
  [/Macintosh/, "Mac"],
  [/Linux/, "Linux"],
];

/** "Chrome di Android": the browser and system a sign-in came from, in plain words. The header is the client's own claim, so only names from these lists are shown. */
export function deviceName(userAgent: string | null): string {
  const pick = (list: [RegExp, string][]) => list.find(([re]) => re.test(userAgent ?? ""))?.[1];
  return [pick(BROWSERS), pick(SYSTEMS)].filter(Boolean).join(" di ") || "Perangkat tidak dikenal";
}
