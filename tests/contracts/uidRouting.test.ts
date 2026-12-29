import { expect, it } from "vitest";
import { routeUid } from "../../contracts/uidRouting";

it.each([
  ["100000001", "cn", "prod_gf_cn"],
  ["200000001", "cn", "prod_gf_cn"],
  ["500000001", "cn", "prod_qd_cn"],
  ["600000001", "os", "prod_official_usa"],
  ["700000001", "os", "prod_official_eur"],
  ["800000001", "os", "prod_official_asia"],
  ["900000001", "os", "prod_official_cht"],
])("routes %s", (uid, region, server) => {
  expect(routeUid(uid)).toEqual({ region, server });
});
it.each(["", "123", "400000001", "1000000000", "800000001x"])(
  "rejects %s",
  (uid) => {
    expect(routeUid(uid)).toBeNull();
  }
);
