/// <reference types="vite/client" />

interface Navigator {
  readonly windowControlsOverlay?: EventTarget & { readonly visible: boolean }
}
