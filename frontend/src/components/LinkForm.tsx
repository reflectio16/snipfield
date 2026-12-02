import { useState, type FormEvent } from "react";
import type { Item } from "../types";

type LinkFormProps = {
  categoryId: number;
  onCreated: (item: Item) => void;
};

function LinkForm({ categoryId, onCreated }: LinkFormProps) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch(`/api/categories/${categoryId}/links`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ url: trimmedUrl }),
      });

      if (!res.ok) {
        const body = await res.json();
        setError(
          Array.isArray(body.message) ? body.message.join(", ") : body.message,
        );
        return;
      }

      onCreated(await res.json());
      setUrl("");
    } catch {
      setError("Failed to add link, Check your connection.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <input
        type="url"
        placeholder="https://example.com"
        value={url}
        onChange={(event) => setUrl(event.target.value)}
        required
      />
      <button type="submit" disabled={!url.trim() || submitting}>
        {submitting ? "Adding…" : "Add link"}
      </button>
      {error && <p>Error: {error}</p>}
    </form>
  );
}

export default LinkForm;
