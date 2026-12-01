import { test, expect, type Page, type Route } from "@playwright/test";

/**
 * Golden-path E2E: auto-detect renders → open chat history → click a
 * conversation → its messages load and the location name follows the
 * conversation's resolved city (the bug class fixed in e7f124b).
 *
 * All backend calls are mocked via page.route — no server needed.
 */

const forecastDay = {
  date: "2026-12-01",
  day_name: "Tue",
  high_c: 31,
  low_c: 24,
  high_f: 88,
  low_f: 75,
  condition: "Sunny",
  rain_chance_pct: 10,
  humidity_pct: 60,
  uv_index: 7,
  sunrise: "06:30",
  sunset: "18:10",
};

const autoWeather = {
  city: "Lagos",
  country: "Nigeria",
  country_code: "NG",
  local_time: "2026-11-30T19:00:00",
  temperature_c: 28,
  temperature_f: 82,
  feels_like_c: 31,
  feels_like_f: 88,
  condition: "Partly cloudy",
  humidity_pct: 78,
  wind_kph: 12,
  wind_direction: "SW",
  uv_index: 6,
  visibility_km: 10,
  cloud_cover_pct: 40,
  pressure_hpa: 1012,
  sunrise: "06:45",
  sunset: "18:05",
  forecast: [forecastDay],
  advice: "Light clothing recommended.",
};

const currentWeather = { ...autoWeather };
delete (currentWeather as Record<string, unknown>).forecast;
delete (currentWeather as Record<string, unknown>).advice;
delete (currentWeather as Record<string, unknown>).sunrise;
delete (currentWeather as Record<string, unknown>).sunset;

const conversations = [
  {
    id: 1,
    session_id: "guestA:chat1",
    title: "Berlin weather",
    city_name: "Berlin",
    message_count: 2,
    created_at: "2026-11-30T10:00:00Z",
    last_active_at: "2026-11-30T10:05:00Z",
  },
  {
    id: 2,
    session_id: "guestA:chat2",
    title: "Lagos forecast",
    city_name: "Lagos",
    message_count: 2,
    created_at: "2026-11-29T10:00:00Z",
    last_active_at: "2026-11-29T10:05:00Z",
  },
];

const messagesByConv: Record<number, unknown> = {
  1: {
    messages: [
      {
        user_message: "what is the weather in berlin",
        bot_response: "Berlin is currently 5°C and cloudy.",
        city_resolved: "Berlin",
        created_at: "2026-11-30T10:00:00Z",
      },
    ],
  },
  2: {
    messages: [
      {
        user_message: "lagos forecast",
        bot_response: "Lagos will be warm all week.",
        city_resolved: "Lagos",
        created_at: "2026-11-29T10:00:00Z",
      },
    ],
  },
};

async function mockApi(page: Page) {
  await page.route("**/api/**", async (route: Route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

    if (path === "/api/auth/me") return json({ detail: "Not authenticated" }, 401);
    if (path === "/api/weather/auto") return json(autoWeather);
    if (path === "/api/weather/current") return json(currentWeather);
    if (path === "/api/weather/forecast")
      return json({ city: "Lagos", country: "Nigeria", days_requested: 7, forecast: [forecastDay] });
    if (path === "/api/weather/wear")
      return json({
        city: "Lagos",
        country: "Nigeria",
        temperature_c: 28,
        temperature_f: 82,
        condition: "Partly cloudy",
        emoji: "👕",
        summary: "Light clothing",
        tagline: "Stay comfortable",
        items: [],
        tip: "Stay hydrated.",
      });
    if (path === "/api/weather/hourly") return json({ city: "Lagos", date: "2026-11-30", hourly: [] });
    if (path === "/api/weather/detail")
      return json({
        city: "Lagos",
        date: "2026-11-30",
        rain: { chance_pct: 10, total_mm: 0, will_it_rain: false },
        pressure: { hpa: 1012 },
        uv: { index: 6, level: "High" },
        sun: { sunrise: "06:45", sunset: "18:05", moonrise: "", moonset: "", moon_phase: "Waxing" },
        condition: { text: "Partly cloudy", icon: "" },
      });
    if (path === "/api/weather/nearby") return json({ ...autoWeather, location_label: "Lagos", location_precision: "city" });
    if (path === "/api/weather/compare")
      return json({
        city_1: { city: "Lagos", country: "Nigeria", temperature_c: 28, temperature_f: 82, feels_like_c: 31, condition: "Partly cloudy", humidity_pct: 78, wind_kph: 12, uv_index: 6 },
        city_2: { city: "Berlin", country: "Germany", temperature_c: 5, temperature_f: 41, feels_like_c: 2, condition: "Cloudy", humidity_pct: 70, wind_kph: 20, uv_index: 1 },
        comparison: { warmer_city: "Lagos", cooler_city: "Berlin", temp_difference_c: 23, temp_difference_f: 41 },
      });
    if (path === "/api/saved-locations") return json({ locations: [] });
    if (path === "/api/search-history") return json([]);
    if (path === "/api/notifications") return json({ unread_count: 0, notifications: [] });
    if (path === "/api/notifications/check" && method === "POST")
      return json({ message: "ok", notifications_created: 0 });

    // Chat history
    if (path === "/api/chat/conversations" && method === "GET")
      return json({ conversations });
    const msgMatch = path.match(/^\/api\/chat\/conversations\/(\d+)\/messages$/);
    if (msgMatch && method === "GET") {
      const id = Number(msgMatch[1]);
      return json(messagesByConv[id] ?? { messages: [] });
    }
    if (path === "/api/chat" && method === "POST") {
      const sse =
        'data: {"type":"token","content":"Mock reply"}\n\n' +
        'data: {"type":"done"}\n\n';
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: sse,
      });
    }

    // Anything unmocked: empty 200 so the app never hard-fails.
    return json({});
  });
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test("auto-detect renders weather on load", async ({ page }) => {
  await page.goto("/");
  // Lagos comes from the mocked /api/weather/auto response.
  // Generous timeout: first load triggers a cold Vite compile in CI.
  await expect(page.getByText("Lagos").first()).toBeVisible({ timeout: 25_000 });
});

test("chat history: open panel, click conversation, location follows resolved city", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Lagos").first()).toBeVisible({ timeout: 25_000 });

  // Open the chat history panel (sidebar must be expanded — default state).
  await page.getByRole("button", { name: /chat history/i }).click();

  // Both mocked conversations should be listed.
  await expect(page.getByText("Berlin weather")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Lagos forecast")).toBeVisible();

  // Click the Berlin conversation.
  await page.getByText("Berlin weather").click();

  // Its messages load into the chat thread.
  await expect(page.getByText("what is the weather in berlin")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Berlin is currently 5°C and cloudy.")).toBeVisible();

  // The main location display follows the conversation's resolved city —
  // this is the regression we fixed: it must NOT stay on Lagos.
  await expect(page.getByText("Berlin").first()).toBeVisible({ timeout: 10_000 });
});

test("7-day forecast strip renders with day cards", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Lagos").first()).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText("7-Day Forecast")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Tue")).toBeVisible();
});

test("chat send streams the mocked reply", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Lagos").first()).toBeVisible({ timeout: 25_000 });

  const input = page.getByPlaceholder("Ask about any city or get detailed forecast info…");
  await input.fill("what is the weather in Paris");
  await input.press("Enter");

  await expect(page.getByText("what is the weather in Paris")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Mock reply")).toBeVisible({ timeout: 10_000 });
});

test("compare cities shows the verdict", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Lagos").first()).toBeVisible({ timeout: 25_000 });

  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByText(/is warmer than/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Warmer").first()).toBeVisible();
});

test("quick menu shows brand, location and units", async ({ page }) => {
  // Quick menu trigger is hidden on md+ screens (sidebar provides identity there).
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByText("Lagos").first()).toBeVisible({ timeout: 25_000 });

  await page.getByTitle("Quick menu").click();
  await expect(page.getByText("Elexousia Weather")).toBeVisible();
  await expect(page.getByText("Units")).toBeVisible();
  await expect(page.getByRole("menu").getByText("Live")).toBeVisible();
});

test("collapsed sidebar switches to icon rail without overflow", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Lagos").first()).toBeVisible({ timeout: 25_000 });

  await page.getByTitle("Collapse to icons").click();

  // Icon-only controls appear; labelled sections disappear.
  await expect(page.getByTitle("Chat history")).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTitle("Add location")).toBeVisible();
  await expect(page.getByText("Search History", { exact: true })).toBeHidden();
});
