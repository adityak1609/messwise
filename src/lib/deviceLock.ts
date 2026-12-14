export function withDeviceLock<T>(operation: () => Promise<T>): Promise<T> {
  return globalThis.navigator?.locks ? navigator.locks.request('messwise.device.write', operation) : operation();
}
