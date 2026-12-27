import { absoluteUrl, appUrl, publicUrl } from "./absolute-url";

describe("absoluteUrl", () => {
  describe("when NEXT_PUBLIC_BASE_URL is set", () => {
    beforeAll(() => {
      process.env.NEXT_PUBLIC_BASE_URL = "https://example.com";
    });

    afterAll(() => {
      delete process.env.NEXT_PUBLIC_BASE_URL;
    });

    it("should return the value of NEXT_PUBLIC_BASE_URL", () => {
      expect(absoluteUrl()).toBe("https://example.com");
    });
    it("should return the correct absolute URL with query params", () => {
      expect(absoluteUrl("/", { test: "test" })).toBe(
        "https://example.com/?test=test",
      );
    });
    it("should return the correct absolute URL with a subpath and query params", () => {
      expect(absoluteUrl("/test", { test: "test" })).toBe(
        "https://example.com/test?test=test",
      );
    });
  });

  describe("when NEXT_PUBLIC_BASE_URL is not set", () => {
    it("should return the correct absolute URL with a subpath and query params", () => {
      expect(absoluteUrl("/test", { test: "test" })).toBe(
        "http://localhost:3000/test?test=test",
      );
    });

    describe("when VERCEL_URL is set", () => {
      beforeAll(() => {
        process.env.VERCEL_URL = "example.vercel.com";
      });

      afterAll(() => {
        delete process.env.VERCEL_URL;
      });

      it("should return the correct absolute URL with a subpath and query params", () => {
        expect(absoluteUrl("/test", { test: "test" })).toBe(
          "https://example.vercel.com/test?test=test",
        );
      });

      describe("and VERCEL_BRANCH_URL is set", () => {
        beforeAll(() => {
          process.env.VERCEL_BRANCH_URL = "branch.vercel.com";
        });

        afterAll(() => {
          delete process.env.VERCEL_BRANCH_URL;
        });

        it("should prefer VERCEL_BRANCH_URL", () => {
          expect(absoluteUrl("/test", { test: "test" })).toBe(
            "https://branch.vercel.com/test?test=test",
          );
        });
      });
    });
  });
});

describe("public pages", () => {
  beforeAll(() => {
    process.env.NEXT_PUBLIC_BASE_URL = "https://app.example.com";
  });

  afterAll(() => {
    delete process.env.NEXT_PUBLIC_BASE_URL;
  });

  describe("when they share the app's origin", () => {
    it("should build public URLs on the app's origin", () => {
      expect(publicUrl("/invite/abc")).toBe(
        "https://app.example.com/invite/abc",
      );
    });

    it("should keep links to the app relative", () => {
      expect(appUrl("/login?redirectTo=%2Finvite%2Fabc")).toBe(
        "/login?redirectTo=%2Finvite%2Fabc",
      );
    });
  });

  describe("when they have their own origin", () => {
    beforeAll(() => {
      process.env.NEXT_PUBLIC_PUBLIC_BASE_URL = "https://example.com";
    });

    afterAll(() => {
      delete process.env.NEXT_PUBLIC_PUBLIC_BASE_URL;
    });

    it("should build public URLs on that origin", () => {
      expect(publicUrl("/invite/abc")).toBe("https://example.com/invite/abc");
    });

    it("should point links to the app at the app's origin", () => {
      expect(appUrl("/login?redirectTo=%2Finvite%2Fabc")).toBe(
        "https://app.example.com/login?redirectTo=%2Finvite%2Fabc",
      );
    });
  });
});
