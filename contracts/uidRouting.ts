const SERVER_BY_UID_PREFIX = {
  "1": "prod_gf_cn",
  "2": "prod_gf_cn",
  "5": "prod_qd_cn",
  "6": "prod_official_usa",
  "7": "prod_official_eur",
  "8": "prod_official_asia",
  "9": "prod_official_cht",
} as const;
export function isUid(value: unknown): value is string {
  return typeof value === "string" && /^\d{9}$/.test(value);
}
export function routeUid(uid: string) {
  if (!isUid(uid)) return null;
  const prefix = uid.slice(0, -8);
  const server =
    SERVER_BY_UID_PREFIX[prefix as keyof typeof SERVER_BY_UID_PREFIX];
  if (!server) return null;
  const region: "cn" | "os" =
    server.startsWith("prod_gf_") || server.startsWith("prod_qd_")
      ? "cn"
      : "os";
  return { region, server };
}
