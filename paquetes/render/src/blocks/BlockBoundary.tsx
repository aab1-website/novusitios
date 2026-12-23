"use client";

import { Component, type ReactNode } from "react";

type State = { failed: boolean };

/** Barrera de errores de un bloque: si el bloque lanza al dibujarse en el navegador, se omite y sus hermanos siguen en pantalla. */
export class BlockBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}
