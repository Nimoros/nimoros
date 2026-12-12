"use client";

import Form from "next/form";
import { ArrowRight } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { parseRepositoryInput } from "@/lib/repository";
import styles from "./InspectionStart.module.css";

export function InspectionStart() {
  const repositoryInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");

  function configure(event: FormEvent<HTMLFormElement>) {
    const field = repositoryInput.current;
    if (!field) return;
    try {
      const { owner, repository } = parseRepositoryInput(field.value, "");
      field.value = `https://github.com/${owner}/${repository}`;
    } catch (cause) {
      event.preventDefault();
      setError(cause instanceof Error ? cause.message : "Enter a public GitHub repository URL.");
      field.focus();
    }
  }

  return (
    <section className={styles.section} aria-labelledby="inspection-start-title">
      <div className={`${styles.intro} sky-arrive`}>
        <h2 id="inspection-start-title">Inspect your own repository</h2>
        <p>Choose a branch and optional skill directory in the workspace before running your inspection.</p>
      </div>
      <Form className={`${styles.form} sky-arrive`} action="/app/inspect" onSubmit={configure}>
        <label htmlFor="inspection-start-url">Public GitHub repository URL</label>
        <div className={styles.controls}>
          <input
            id="inspection-start-url"
            ref={repositoryInput}
            type="url"
            name="repository"
            placeholder="https://github.com/owner/repository"
            required
            maxLength={512}
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "inspection-start-error" : undefined}
            onChange={() => { if (error) setError(""); }}
          />
          <button type="submit">Configure inspection <ArrowRight size={16} aria-hidden="true" /></button>
        </div>
        {error && <p id="inspection-start-error" className={styles.error} role="alert">{error}</p>}
      </Form>
    </section>
  );
}
