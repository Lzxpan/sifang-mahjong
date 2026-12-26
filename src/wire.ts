import type { View, Move } from "./game";
export type Line = {id:string; seat:number; char:number; text:string}
export interface RoomView {
  blocked?: number[]
  code: string;
  quick: boolean;
  host: number;
  seat: number;
  deadline: number;
  roster: { char: number; status: "玩家" | "離線" | "電腦" | "空位" }[];
  game?: View;
}
export type RequestMsg =
  | { op: "hello"; char: number; token?: string; visitor?:string; rules?:boolean; appSession?:string }
  | { op:"chat"; text:string; rules:boolean }
  | { op:"moderate"; action:"block"|"unblock"|"report"; seat:number; id?:string }
  | { op: "start" | "leave" }
  | { op: "play"; id: string; move: Move; version: number };
export interface ResponseMsg {
  chat?: Line;
  state?: RoomView;
  token?: string;
  error?: string;
}
