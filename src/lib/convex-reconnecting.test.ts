import type { ConnectionState } from "convex/browser";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import {
  RECONNECTING_NOTICE_DELAY_MS,
  createConvexReconnectingStore,
} from "@/lib/convex-reconnecting";
import type { ConvexConnectionSource } from "@/lib/convex-reconnecting";

const connected: ConnectionState = {
  hasInflightRequests: false,
  isWebSocketConnected: true,
  timeOfOldestInflightRequest: null,
  hasEverConnected: true,
  connectionCount: 1,
  connectionRetries: 0,
  inflightMutations: 0,
  inflightActions: 0,
};

const disconnected: ConnectionState = { ...connected, isWebSocketConnected: false };

const firstConnect: ConnectionState = {
  ...connected,
  isWebSocketConnected: false,
  hasEverConnected: false,
  connectionCount: 0,
};

/** A connection that publishes state changes the way `ConvexReactClient` does. */
function fakeConnection(initial: ConnectionState) {
  let state = initial;
  const subscribers = new Set<(state: ConnectionState) => void>();

  const source: ConvexConnectionSource = {
    connectionState: () => state,
    subscribeToConnectionState(cb) {
      subscribers.add(cb);

      return () => {
        subscribers.delete(cb);
      };
    },
  };

  return {
    source,
    publish(next: ConnectionState) {
      state = next;

      for (const cb of subscribers) cb(next);
    },
    subscriberCount: () => subscribers.size,
  };
}

function subscribedStore(initial: ConnectionState) {
  const connection = fakeConnection(initial);
  const store = createConvexReconnectingStore(connection.source, RECONNECTING_NOTICE_DELAY_MS);

  let notifications = 0;

  const unsubscribe = store.subscribe(() => {
    notifications += 1;
  });

  return { connection, store, unsubscribe, notifications: () => notifications };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test("the notice shows once a lost connection has stayed down for the delay", () => {
  const { connection, store, notifications } = subscribedStore(connected);

  connection.publish(disconnected);
  vi.advanceTimersByTime(RECONNECTING_NOTICE_DELAY_MS - 1);
  expect(store.getSnapshot()).toBe(false);

  vi.advanceTimersByTime(1);
  expect(store.getSnapshot()).toBe(true);
  expect(notifications()).toBe(1);
});

test("the notice clears as soon as the connection is back", () => {
  const { connection, store } = subscribedStore(connected);
  connection.publish(disconnected);
  vi.advanceTimersByTime(RECONNECTING_NOTICE_DELAY_MS);

  connection.publish(connected);

  expect(store.getSnapshot()).toBe(false);
});

test("a blip shorter than the delay never shows the notice", () => {
  const { connection, store, notifications } = subscribedStore(connected);

  connection.publish(disconnected);
  vi.advanceTimersByTime(RECONNECTING_NOTICE_DELAY_MS / 2);
  connection.publish(connected);
  vi.advanceTimersByTime(RECONNECTING_NOTICE_DELAY_MS);

  expect(store.getSnapshot()).toBe(false);
  expect(notifications()).toBe(0);
});

test("further state changes while disconnected do not restart the delay", () => {
  const { connection, store } = subscribedStore(connected);

  connection.publish(disconnected);
  vi.advanceTimersByTime(RECONNECTING_NOTICE_DELAY_MS / 2);
  connection.publish({ ...disconnected, connectionRetries: 1, inflightMutations: 1 });
  vi.advanceTimersByTime(RECONNECTING_NOTICE_DELAY_MS / 2);

  expect(store.getSnapshot()).toBe(true);
});

test("the first connection never shows the notice, however long it takes", () => {
  const { store } = subscribedStore(firstConnect);

  vi.advanceTimersByTime(RECONNECTING_NOTICE_DELAY_MS * 10);

  expect(store.getSnapshot()).toBe(false);
});

test("a store subscribed while already disconnected shows the notice after the delay", () => {
  const { store } = subscribedStore(disconnected);

  vi.advanceTimersByTime(RECONNECTING_NOTICE_DELAY_MS);

  expect(store.getSnapshot()).toBe(true);
});

test("the last unsubscribe stops listening to the client and drops a pending notice", () => {
  const { connection, store, unsubscribe } = subscribedStore(connected);
  connection.publish(disconnected);

  unsubscribe();
  vi.advanceTimersByTime(RECONNECTING_NOTICE_DELAY_MS);

  expect(connection.subscriberCount()).toBe(0);
  expect(store.getSnapshot()).toBe(false);
});
