jest.mock("@/lib/auth-server", () => ({ getSession: jest.fn(async () => ({ user: { id: "user1" } })) }));

import { NextRequest } from "next/server";
import { GET } from "../route";

const connect = () => GET(new NextRequest("http://localhost/api/profile/calendar-connections/google/authorize"));

it("gives every connect tab its own state cookie", async () => {
  process.env.GOOGLE_ID = "test-id";
  const names = [];
  for (const res of [await connect(), await connect()]) {
    const state = new URL(res.headers.get("location")!).searchParams.get("state");
    const [cookie] = res.cookies.getAll();
    expect(cookie).toMatchObject({ name: `gcal_oauth_state_${state}`, httpOnly: true, sameSite: "lax", maxAge: 600 });
    names.push(cookie.name);
  }
  expect(names[0]).not.toBe(names[1]);
});
