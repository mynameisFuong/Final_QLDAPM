"use client";

import { Component, type ReactNode } from "react";

/**
 * Guards the WebGL 3D hub: a renderer that throws mid-mount (a GPU driver
 * that reports support but then refuses to create a context, a lost context
 * on an unrelated tab) would otherwise take the whole page down with it,
 * since nothing upstream of a `next/dynamic` client component catches a
 * synchronous render error. Catching it here and switching to `fallback`
 * (the same 2D platform list already used below the desktop breakpoint)
 * keeps the page usable instead.
 */
export class SceneErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode; onError?: () => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    this.props.onError?.();
    console.error("Platform hub 3D scene failed, falling back to the list view:", error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
