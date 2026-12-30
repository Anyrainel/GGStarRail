import {
  type ImgHTMLAttributes,
  type ReactElement,
  useMemo,
  useState,
} from "react";
import type { CatalogAssetRef } from "@/domain/assets";
import { resolveCatalogAsset } from "@/lib/assets/urls";

export interface AssetImageProps
  extends CatalogAssetRef,
    Omit<ImgHTMLAttributes<HTMLImageElement>, "id" | "onError" | "src"> {
  smallPortrait?: boolean;
}

export function AssetImage({
  smallPortrait = false,
  kind,
  id,
  sourcePath,
  variant,
  alt,
  loading = "lazy",
  decoding = "async",
  ...imageProps
}: AssetImageProps): ReactElement {
  const resolved = useMemo(
    () => resolveCatalogAsset({ kind, id, sourcePath, variant }),
    [id, kind, sourcePath, variant]
  );
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const thumbnail =
    import.meta.env.PROD && smallPortrait
      ? resolved.src.replace("/webp/", "/webp/small-v1/")
      : resolved.src;
  const src = failedSrc === thumbnail ? resolved.src : thumbnail;
  const usesFallback =
    resolved.startsWithFallback || failedSrc === resolved.src;

  return (
    <img
      {...imageProps}
      alt={alt}
      decoding={decoding}
      loading={loading}
      src={usesFallback ? resolved.fallbackSrc : src}
      data-asset-source={usesFallback ? "generated-fallback" : "local-cache"}
      onError={() => {
        if (!usesFallback) setFailedSrc(src);
      }}
    />
  );
}
