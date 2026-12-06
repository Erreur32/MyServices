import { createContext, useContext } from "react";

/** The alert kinds with no linked source (lib/alertKinds), given by the Notifications page to its rule forms */
export const OffKinds = createContext<ReadonlySet<string>>(new Set());
export const useOffKinds = () => useContext(OffKinds);
