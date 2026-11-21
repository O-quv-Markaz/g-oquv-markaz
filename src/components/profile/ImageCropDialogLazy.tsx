"use client";

import dynamic from "next/dynamic";
import { useRef, type ComponentProps } from "react";

const Dialog = dynamic(() => import("./ImageCropDialog").then((m) => m.ImageCropDialog), { ssr: false });

/** react-easy-crop (and the dialog) are downloaded the first time a photo is picked; afterwards it stays mounted for its exit animation. */
export function ImageCropDialog(props: ComponentProps<typeof Dialog>) {
  const opened = useRef(false);
  if (props.src) opened.current = true;
  return opened.current ? <Dialog {...props} /> : null;
}
