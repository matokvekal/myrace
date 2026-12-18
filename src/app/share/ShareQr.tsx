import React, { useEffect, useState } from "react";
import { plainShareUrl } from "./shareUrl";
import styles from "./shareQr.module.css";

/** QR code of the race's public link. The library loads on demand; renders nothing if it fails. */
export function ShareQr({ url, size = 160, label }: { url?: string; size?: number; label?: string }) {
  const target = url ?? plainShareUrl();
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    import("qrcode")
      .then((m) => m.toDataURL(target, { margin: 1, width: size * 2, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } }))
      .then((d) => !off && setSrc(d))
      .catch(() => !off && setSrc(null));
    return () => {
      off = true;
    };
  }, [target, size]);
  if (!src) return null;
  return (
    <figure className={styles.qr} data-testid="share-qr">
      <img src={src} width={size} height={size} alt="QR code: open this race on your phone" />
      {label && <figcaption>{label}</figcaption>}
    </figure>
  );
}
