/// <reference types="vite/client" />

declare global {
  interface Navigator {
    readonly windowControlsOverlay?: EventTarget & { readonly visible: boolean }
  }
}

declare module 'csstype' {
  interface Properties {
    '--active-item-height'?: string
    '--active-item-left'?: string
    '--active-item-top'?: string
    '--active-item-width'?: string
    '--sidebar-width'?: string
  }
}

export {}
