import { expect, it } from "vitest";
import { isPublicAddress, safeRequest } from "@/lib/net";

it("tells public addresses from private ones", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "::1", "::ffff:127.0.0.1", "fd00::1", "fe80::1", "2002:7f00:1::"]) expect(isPublicAddress(ip), ip).toBe(false);
  for (const ip of ["8.8.8.8", "2606:4700:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
});
it("refuses private hosts however they are written", async () => {
  for (const url of ["http://127.0.0.1:1/", "http://localhost:1/", "http://[::1]:1/", "http://2130706433/", "http://[::ffff:10.0.0.1]/"]) await expect(safeRequest(url), url).rejects.toThrow(/private network/);
  await expect(safeRequest("file:///etc/passwd")).rejects.toThrow(/https/);
});
