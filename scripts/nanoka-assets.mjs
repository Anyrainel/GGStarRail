import path from "node:path";

const host = "https://static.nanoka.cc/assets/hsr";
export const catalogArtworkKinds = [
  "character",
  "light-cone",
  "relic-set",
  "relic-piece",
];

export function nanokaArtworkRequests(collection, records) {
  return records.flatMap((record) => {
    const id = String(record.id);
    if (!/^\d+$/.test(id)) throw new Error(`Invalid Nanoka artwork ID: ${id}`);
    if (collection === "characters")
      return [
        {
          kind: "character",
          id,
          variant: "avatar",
          source_url: `${host}/avataricon/avatar/${id}.webp`,
          ...(record.artwork_preview ? { preview: true } : {}),
        },
        {
          kind: "character",
          id,
          variant: "round",
          source_url: `${host}/avatarroundicon/${id}.webp`,
        },
      ];
    if (collection === "light_cones")
      return [
        {
          kind: "light-cone",
          id,
          variant: "portrait",
          source_url: `${host}/lightconemaxfigures/${id}.webp`,
        },
        {
          kind: "light-cone",
          id,
          variant: "icon",
          source_url: `${host}/lightconemediumicon/${id}.webp`,
        },
      ];
    const filename = path.posix.basename(record.icon_path ?? "");
    if (!/^[A-Za-z0-9_]+\.png$/.test(filename))
      throw new Error(`Invalid Nanoka artwork path: ${record.icon_path}`);
    return [
      {
        kind: collection === "relic_sets" ? "relic-set" : "relic-piece",
        id,
        source_url: `${host}/${collection === "relic_sets" ? "itemfigures" : "relicfigures"}/${filename.replace(/\.png$/, ".webp")}`,
      },
    ];
  });
}
