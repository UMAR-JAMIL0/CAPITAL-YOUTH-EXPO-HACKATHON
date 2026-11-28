"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import FeatureWorkspace from "./FeatureWorkspace.tsx";
import UploadedImageCheck from "./UploadedImageCheck.tsx";
import { findFeature } from "../../lib/features/catalog.ts";
import styles from "./VisualForensicsWorkspace.module.css";

type ForensicTool = "deepfake" | "image-reuse";

export default function VisualForensicsWorkspace() {
  const searchParams = useSearchParams();
  const [selected, setSelected] = useState<ForensicTool>(
    searchParams.get("tool") === "image-reuse" ? "image-reuse" : "deepfake",
  );
  const feature = findFeature(selected);
  if (!feature) return null;

  return (
    <div className={styles.workspace}>
      <div className={styles.heading}>
        <div><p className={styles.eyebrow}>MEDIA ANALYSIS</p><h1>Visual forensics</h1></div>
        <div className={styles.tabs} role="tablist" aria-label="Visual forensics tools">
          <button type="button" role="tab" aria-selected={selected === "deepfake"} className={selected === "deepfake" ? styles.active : ""} onClick={() => setSelected("deepfake")}>Deepfake assessment</button>
          <button type="button" role="tab" aria-selected={selected === "image-reuse"} className={selected === "image-reuse" ? styles.active : ""} onClick={() => setSelected("image-reuse")}>Image reuse</button>
        </div>
      </div>
      <UploadedImageCheck />
      <FeatureWorkspace key={selected} feature={feature} />
    </div>
  );
}
