import { useEffect, useState } from 'react';
import { qs } from '../api/client';
import type { CalculatorInfo } from '../api/types';
import { Async, IllustrativeChip, PageHeader } from '../components/ui';
import { CALCULATORS, CalculatorInputError, compute, display, INPUT_LABELS } from '../lib/calculators';
import { listPacks } from '../lib/offline';
import { useApi } from '../lib/useApi';
import { useSession } from '../state/session';

export function ToolsPage() {
  const { departmentId, status } = useSession();
  const offline = status === 'offline';
  const state = useApi<CalculatorInfo[]>(offline ? null : `/api/calculators${qs({ departmentId })}`);
  const [stored, setStored] = useState<CalculatorInfo[] | null>(null);
  useEffect(() => {
    if (!offline) return;
    listPacks().then(p => {
      const codes = new Set(p.flatMap(x => x.content.calculators.map(c => c.code)));
      setStored(CALCULATORS.filter(c => codes.size === 0 || codes.has(c.code)));
    }).catch(() => setStored(CALCULATORS));
  }, [offline]);

  return (
    <>
      <PageHeader title="Tools" lead={<>Calculators chosen for this department (setting tools.calculators). They work offline too. <IllustrativeChip /></>} />
      <div data-tour="tools-list">
        {offline ? (stored && <CalculatorGrid list={stored} />) : <Async state={state} empty={d => d.length === 0}>{list => <CalculatorGrid list={list} />}</Async>}
      </div>
    </>
  );
}

function CalculatorGrid({ list }: { list: CalculatorInfo[] }) {
  return <div className="tiles">{list.map(c => <Calculator key={c.code} calc={c} />)}</div>;
}

export function Calculator({ calc }: { calc: CalculatorInfo }) {
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const calculate = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const value = compute(calc.code, inputs);
      setResult(`${display(calc.code, value)} ${calc.resultUnit}`);
      setError(null);
    } catch (err) {
      setResult(null);
      setError(err instanceof CalculatorInputError ? err.message : 'Could not calculate.');
    }
  };
  return (
    <section className="card tile" id={calc.code} aria-labelledby={`calc-${calc.code}`}>
      <h2 id={`calc-${calc.code}`}>{calc.name}</h2>
      <p className="formula"><span className="small muted">Formula</span> <code>{calc.formula}</code></p>
      <form onSubmit={calculate} noValidate>
        {calc.inputs.map(name => (
          <div key={name} className="field field-inline">
            <label htmlFor={`${calc.code}-${name}`}>{INPUT_LABELS[name]?.label ?? name} ({INPUT_LABELS[name]?.unit ?? ''})</label>
            <input id={`${calc.code}-${name}`} inputMode="decimal" value={inputs[name] ?? ''} onChange={e => setInputs(p => ({ ...p, [name]: e.target.value }))} />
          </div>
        ))}
        <button type="submit" className="btn btn-primary">Calculate</button>
      </form>
      <div aria-live="polite">
        {result && <p className="calc-result" data-testid={`result-${calc.code}`}>{result} <span className="small muted">(illustrative)</span></p>}
        {error && <p className="hint-warn" role="alert">{error}</p>}
      </div>
    </section>
  );
}
