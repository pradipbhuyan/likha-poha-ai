import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import AdminAIStudioPage from "../pages/AdminAIStudioPage";
import { getProviders, updateProvider } from "../api/aiStudio";

vi.mock("../api/aiStudio", () => ({
  getGenerationJobs: vi.fn(), getKnowledgeSources: vi.fn(),
  getModelProfiles: vi.fn(), getPromptTemplates: vi.fn(),
  getProviderCatalog: vi.fn(), getProviders: vi.fn(),
  getQualityMetrics: vi.fn(), getUsageSummary: vi.fn(),
  testProviderConnection: vi.fn(), updateModelProfile: vi.fn(),
  updatePromptTemplate: vi.fn(), updateProvider: vi.fn(),
}));

const provider = {
  provider_key: "groq", display_name: "Synthetic Groq",
  current_model: "synthetic-model", base_url: "synthetic-url",
  temperature: 0.4, max_tokens: 1234, timeout_s: 30, is_enabled: true,
  has_api_key: true, masked_key: "••••••••", suggested_models: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  getProviders.mockResolvedValue({ providers: [provider] });
});

async function openProvider() {
  render(<AdminAIStudioPage user={{ role: "admin" }} />);
  fireEvent.click(await screen.findByRole("button", { name: /synthetic groq/i }));
}

test("blank key is omitted, configuration is sent and providers reload", async () => {
  updateProvider.mockResolvedValue({ success: true, message: "synthetic saved" });
  await openProvider();
  expect(screen.getByTestId("provider-key-groq")).toHaveValue("");
  fireEvent.click(screen.getByTestId("provider-save-btn"));
  await waitFor(() => expect(updateProvider).toHaveBeenCalledWith("groq", {
    model: "synthetic-model", base_url: "synthetic-url", temperature: 0.4,
    max_tokens: 1234, timeout_s: 30, is_enabled: true,
  }));
  expect(await screen.findByText("synthetic saved")).toBeInTheDocument();
  await waitFor(() => expect(getProviders).toHaveBeenCalledTimes(2));
});

test.each([
  ["••masked", undefined],
  ["synthetic-new-key", "synthetic-new-key"],
])("key input %s is handled by provider save", async (entered, expected) => {
  updateProvider.mockResolvedValue({ success: true, message: "synthetic saved" });
  await openProvider();
  fireEvent.change(screen.getByTestId("provider-key-groq"), { target: { value: entered } });
  fireEvent.click(screen.getByTestId("provider-save-btn"));
  await waitFor(() => expect(updateProvider).toHaveBeenCalledTimes(1));
  const payload = updateProvider.mock.calls[0][1];
  if (expected === undefined) expect(payload).not.toHaveProperty("api_key");
  else expect(payload.api_key).toBe(expected);
});

test("save error is displayed without reloading", async () => {
  updateProvider.mockRejectedValue(new Error("synthetic save error"));
  await openProvider();
  fireEvent.click(screen.getByTestId("provider-save-btn"));
  expect(await screen.findByText("synthetic save error")).toBeInTheDocument();
  expect(getProviders).toHaveBeenCalledTimes(1);
});

test("reload error after save is suppressed and success remains visible", async () => {
  getProviders.mockResolvedValueOnce({ providers: [provider] })
    .mockRejectedValueOnce(new Error("synthetic reload error"));
  updateProvider.mockResolvedValue({ success: true, message: "synthetic saved" });
  await openProvider();
  fireEvent.click(screen.getByTestId("provider-save-btn"));
  await waitFor(() => expect(getProviders).toHaveBeenCalledTimes(2));
  expect(await screen.findByText("synthetic saved")).toBeInTheDocument();
  expect(screen.queryByText("synthetic reload error")).not.toBeInTheDocument();
});
