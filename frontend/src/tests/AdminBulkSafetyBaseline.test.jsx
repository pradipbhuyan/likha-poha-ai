import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import AdminBulkTools from "../components/AdminBulkTools";
import { saveOrShareBlob } from "../utils/nativeSave";

vi.mock("../utils/nativeSave", () => ({ saveOrShareBlob: vi.fn() }));

const students = [
  { id: "s1", username: "Student One", email: "s1@example.test" },
  { id: "s2", username: "Student Two", email: "s2@example.test" },
];
const parents = [{ id: "p1", username: "Parent One", email: "p1@example.test" }];
const teachers = [{ id: "t1", username: "Teacher One", email: "t1@example.test" }];
const mockFetch = vi.fn();

function renderBulk() {
  return render(<AdminBulkTools accessToken="test-token" allStudents={students} allParents={parents} allTeachers={teachers} />);
}

function select(name) {
  fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(name) }));
}

describe("Admin bulk safety baseline", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", mockFetch);
    vi.mocked(saveOrShareBlob).mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test("exports only selected student and parent IDs through the bulk endpoint", async () => {
    const blob = new Blob(["synthetic CSV"], { type: "text/csv" });
    mockFetch.mockResolvedValue({ ok: true, headers: new Headers({ "content-type": "text/csv; charset=utf-8" }), blob: async () => blob });
    renderBulk();
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.getByRole("button", { name: "Export 0 User(s) as CSV" })).toBeDisabled();
    expect(screen.queryByText("Teacher One")).not.toBeInTheDocument();
    select("Student One");
    select("Parent One");
    fireEvent.click(screen.getByRole("button", { name: "Export 2 User(s) as CSV" }));
    await waitFor(() => expect(saveOrShareBlob).toHaveBeenCalledTimes(1));
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/admin\/bulk\/export$/),
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer test-token" }),
        body: JSON.stringify({ user_ids: ["s1", "p1"] }),
      })
    );
    expect(saveOrShareBlob).toHaveBeenCalledWith(blob, expect.stringMatching(/^bulk_export_\d{4}-\d{2}-\d{2}\.csv$/));
    expect(await screen.findByText(/Export requested for 2 user\(s\).*server may return fewer records/i)).toBeInTheDocument();
  });

  test("serializes duplicate selected exports while a download is pending", async () => {
    let finish;
    mockFetch.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    renderBulk();
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    select("Student One");
    const button = screen.getByRole("button", { name: "Export 1 User(s) as CSV" });
    act(() => { fireEvent.click(button); fireEvent.click(button); });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Exporting…" })).toBeDisabled();
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({ user_ids: ["s1"] });
    await act(async () => finish({ ok: true, headers: new Headers({ "content-type": "text/csv" }), blob: async () => new Blob(["id\ns1"], { type: "text/csv" }) }));
    expect(await screen.findByText(/Export requested for 1 user/)).toBeInTheDocument();
    expect(saveOrShareBlob).toHaveBeenCalledTimes(1);
  });

  test("serializes duplicate assignments while the mocked mutation is pending", async () => {
    let finish;
    mockFetch.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    renderBulk();
    fireEvent.change(screen.getByLabelText("Select Teacher"), { target: { value: "t1" } });
    select("Student One");
    const button = screen.getByRole("button", { name: "Assign 1 Student(s)" });
    act(() => { fireEvent.click(button); fireEvent.click(button); });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({ teacher_id: "t1", student_ids: ["s1"] });
    expect(screen.getByRole("button", { name: "Assigning…" })).toBeDisabled();
    await act(async () => finish({ ok: true, json: async () => ({ success: true, assigned: 1 }) }));
    expect(await screen.findByRole("status")).toHaveTextContent("Assigned: 1");
  });

  test("unavailable records cannot be selected and stale selections cannot be exported", async () => {
    const { rerender } = render(<AdminBulkTools accessToken="test-token" allStudents={[null, { username: "Missing ID" }, students[0]]} allParents={[]} allTeachers={[]} />);
    expect(screen.getByRole("alert")).toHaveTextContent("unavailable or malformed");
    expect(screen.getByRole("checkbox", { name: /Missing ID/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    select("Student One");
    rerender(<AdminBulkTools accessToken="test-token" allStudents={[]} allParents={[]} allTeachers={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Export 1 User(s) as CSV" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Selection is empty, unavailable");
    expect(mockFetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.getByRole("button", { name: "Export 0 User(s) as CSV" })).toBeDisabled();
  });

  test("an incomplete assignment response warns to verify before retrying", async () => {
    mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ assigned: 1 }) });
    renderBulk();
    fireEvent.change(screen.getByLabelText("Select Teacher"), { target: { value: "t1" } });
    select("Student One");
    fireEvent.click(screen.getByRole("button", { name: "Assign 1 Student(s)" }));
    const error = await screen.findByRole("alert");
    expect(error).toHaveTextContent("Incomplete bulk response");
    expect(error).toHaveTextContent("Outcome may be unknown");
    expect(screen.getByRole("checkbox", { name: /Student One/ })).toBeChecked();
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["text/html", new Blob(["error"]), /did not return a CSV/],
    ["text/csv", new Blob([]), /empty file/],
  ])("rejects an invalid or empty export (%s)", async (contentType, blob, error) => {
    mockFetch.mockResolvedValue({ ok: true, headers: new Headers({ "content-type": contentType }), blob: async () => blob });
    renderBulk();
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    select("Student One");
    fireEvent.click(screen.getByRole("button", { name: "Export 1 User(s) as CSV" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(error);
    expect(saveOrShareBlob).not.toHaveBeenCalled();
  });

  test.each([
    ["Reset Passwords", "Student One", "Reset 1 Password(s)", /Reset passwords for 1 student/, "/api/admin/bulk/reset-passwords", { student_ids: ["s1"] }],
    ["Grant Access", "Parent One", "Grant Platform Access to 1 User(s)", /Grant Platform Access to 1 user/, "/api/admin/bulk/grant-access", { user_ids: ["p1"], skip_active_paid: true }],
  ])("%s cancellation prevents the request and confirmation sends the expected payload", async (tab, user, action, prompt, endpoint, payload) => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ success: true, message: "Done" }) });
    renderBulk();
    fireEvent.click(screen.getByRole("button", { name: tab }));
    select(user);
    fireEvent.click(screen.getByRole("button", { name: action }));
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(prompt));
    expect(mockFetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: action }));
    await screen.findByText(/Done/);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining(endpoint),
      expect.objectContaining({ method: "POST", body: JSON.stringify(payload) })
    );
  });
});
