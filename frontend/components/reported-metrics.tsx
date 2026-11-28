"use client";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { num, pct } from "@/lib/format";
import { Badge, Callout, Card, CardBody, CardHeader } from "./ui";

const NR = <span className="text-muted-foreground" title="Not present in evaluation_summary.json">not reported</span>;

/** Values come only from evaluation_summary.json. Anything absent is shown as "not reported", never estimated. */
export function ReportedMetrics({ summary, chart = true }: { summary: any; chart?: boolean }) {
  const pv = summary?.classification?.plantvillage_test ?? {};
  const pd = summary?.classification?.plantdoc_official_test ?? {};
  const so = summary?.ood?.species ?? {}; const co = summary?.ood?.condition ?? {};
  const v = (x: any, f: (n: number) => string) => (typeof x === "number" ? f(x) : NR);
  const rows: [string, React.ReactNode, React.ReactNode][] = [
    ["Species accuracy", v(pv.species_accuracy, pct), v(pd.species_accuracy, pct)],
    ["Species macro F1", v(pv.species_macro_f1, num), v(pd.species_macro_f1, num)],
    ["Condition accuracy", v(pv.condition_accuracy, pct), v(pd.condition_accuracy, pct)],
    ["Condition macro F1", v(pv.condition_macro_f1, num), v(pd.condition_macro_f1, num)],
    ["Balanced accuracy", NR, NR],
    ["Species OOD AUROC (energy)", NR, v(so.plantdoc_test_auroc, num)],
    ["Species OOD AUPR", NR, v(so.plantdoc_test_aupr, num)],
    ["Species OOD FPR95", NR, v(so.plantdoc_test_fpr95, num)],
    ["Species unknown-rejection", NR, v(so.plantdoc_test_unknown_rejection, pct)],
    ["Condition OOD AUROC (prototype)", NR, v(co.plantdoc_test_auroc, num)],
    ["Condition OOD AUPR", NR, v(co.plantdoc_test_aupr, num)],
    ["Condition OOD FPR95", NR, v(co.plantdoc_test_fpr95, num)],
    ["Condition unknown-rejection", NR, v(co.plantdoc_test_unknown_rejection, pct)],
  ];
  const cd = [
    { name: "Species acc.", PlantVillage: pv.species_accuracy, PlantDoc: pd.species_accuracy },
    { name: "Species macro-F1", PlantVillage: pv.species_macro_f1, PlantDoc: pd.species_macro_f1 },
    { name: "Condition acc.", PlantVillage: pv.condition_accuracy, PlantDoc: pd.condition_accuracy },
    { name: "Condition macro-F1", PlantVillage: pv.condition_macro_f1, PlantDoc: pd.condition_macro_f1 },
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      <Card>
        <CardHeader title="Reported results" description="From the deployment package’s evaluation_summary.json. Datasets are never combined." />
        <CardBody className="overflow-x-auto">
          <table className="w-full min-w-[380px] text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr className="border-b"><th className="py-2 font-medium">Metric</th><th className="py-2 text-right font-medium">PlantVillage test</th><th className="py-2 text-right font-medium">PlantDoc external test</th></tr></thead>
            <tbody>{rows.map(([k, a, b]) => <tr key={k} className="border-b last:border-0"><td className="py-1.5">{k}</td><td className="py-1.5 text-right tabular-nums">{a}</td><td className="py-1.5 text-right tabular-nums">{b}</td></tr>)}</tbody>
          </table>
        </CardBody>
      </Card>
      <div className="space-y-4">
        {chart && (
          <Card>
            <CardHeader title="Classification: PlantVillage vs PlantDoc" description="Side by side, not averaged" />
            <CardBody>
              <ResponsiveContainer width="100%" height={230}>
                <BarChart data={cd} margin={{ left: -10, right: 8, top: 8 }}>
                  <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                  <YAxis domain={[0, 1]} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                  <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 }} formatter={(x: number) => x?.toFixed(3)} cursor={{ fill: "hsl(var(--muted))" }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="PlantVillage" fill="hsl(var(--primary))" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="PlantDoc" fill="hsl(var(--accent))" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardBody>
          </Card>
        )}
        <Callout tone="warning" title="Condition OOD detection is weak">
          On the external PlantDoc test the condition detector reached AUROC {num(co.plantdoc_test_auroc)} (≈ chance) and rejected {pct(co.plantdoc_test_unknown_rejection, 0)} of unknown diseases; its prototype bank covers {co.prototype_classes ?? "—"} of {co.total_condition_classes ?? "—"} condition classes. Species OOD is only moderate (AUROC {num(so.plantdoc_test_auroc)}, FPR95 {num(so.plantdoc_test_fpr95)}).
        </Callout>
      </div>
    </div>
  );
}
export { Badge };
