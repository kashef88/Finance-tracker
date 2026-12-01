import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

// The server snapshot is used during server rendering and hydration;
// the client snapshot everywhere after that.
export function useClientOnlyValue<S, C>(server: S, client: C): S | C {
  const isClient = useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  );
  return isClient ? client : server;
}
