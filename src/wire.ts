import type { View, Move } from "./game";
export interface RoomView {
  code: string;
  quick: boolean;
  host: number;
  seat: number;
  deadline: number;
  roster: { char: number; status: "玩家" | "離線" | "電腦" | "空位" }[];
  game?: View;
}
export type RequestMsg =
  | { op: "hello"; char: number; token?: string }
  | { op: "start" | "leave" }
  | { op: "play"; id: string; move: Move; version: number };
export interface ResponseMsg {
  state?: RoomView;
  token?: string;
  error?: string;
}
