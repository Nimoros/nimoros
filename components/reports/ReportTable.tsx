import type { ReactNode } from "react";
import s from "./reports.module.css";

export type ReportRow = { id: string; cells: ReactNode[]; selected?: boolean };

export function ReportTable({ label, headings, rows }: { label: string; headings: string[]; rows: ReportRow[] }) {
  return <div className={s.moduleTable}>
    <table role="table" aria-label={label}>
      <thead role="rowgroup"><tr role="row">
        {headings.map(heading => <th key={heading} scope="col" role="columnheader">{heading}</th>)}
      </tr></thead>
      <tbody role="rowgroup">{rows.map(row => <tr role="row" key={row.id} data-selected={row.selected}>
        {row.cells.map((cell, i) => <td role="cell" key={headings[i]} colSpan={i === row.cells.length - 1 ? headings.length - i : undefined}>
          <span className={s.cellLabel} aria-hidden="true">{headings[i]}</span>
          <div>{cell}</div>
        </td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}
