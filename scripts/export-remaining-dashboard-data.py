"""Export the remaining portfolio dashboards without public server dependencies.

Supply --sources with airline-source, incidents-source, soc-source and
jobs-source checkouts. Each project runs in a separate process to keep its
own `src`/`app` Python package isolated. Original training/ingestion jobs are
not launched; only local fixture analysis and snapshot export take place.
"""
import argparse
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--sources', type=Path, required=True)
parser.add_argument('--one', choices=['airline', 'incidents', 'soc', 'jobs'])
args = parser.parse_args()
sources = args.sources.resolve()
target = Path(__file__).resolve().parents[1] / 'public/dashboards'
target.joinpath('data').mkdir(parents=True, exist_ok=True)


def revision(path):
    return subprocess.check_output(['git', '-C', str(path), 'rev-parse', 'HEAD'], text=True).strip()


def save(name, data):
    text = json.dumps(data, allow_nan=False, ensure_ascii=False, separators=(',', ':'))
    target.joinpath('data', name + '.json').write_text(text + '\n')
    print(name, f'{len(text):,} bytes')


def records(path):
    import pandas as pd
    return json.loads(pd.read_csv(path).to_json(orient='records', double_precision=15))


if args.one is None:
    for name in ['airline', 'incidents', 'soc', 'jobs']:
        subprocess.run([sys.executable, __file__, '--sources', str(sources), '--one', name], check=True)
    manifest_path = target / 'data/manifest.json'
    manifest = json.loads(manifest_path.read_text())
    manifest['extendedExportedAt'] = datetime.now(timezone.utc).isoformat()
    manifest['sources'].update({key: revision(sources / (key + '-source'))
                                for key in ['airline', 'incidents', 'soc', 'jobs']})
    save('manifest', manifest)
elif args.one == 'airline':
    folder = sources / 'airline-source'
    dataset = {'revision': revision(folder), 'kpis': json.loads((folder / 'dashboard/data/kpis.json').read_text())}
    dataset.update({p.stem: records(p) for p in (folder / 'dashboard/data').glob('*.csv')})
    assert sum(r['flights'] for r in dataset['airlines']) == dataset['kpis']['flights'] == 5819079
    save('airline', dataset)
elif args.one == 'jobs':
    folder = sources / 'jobs-source'
    dataset = {'revision': revision(folder)}
    dataset.update({p.stem: records(p) for p in (folder / 'dashboard/data').glob('*.csv')})
    latest = dataset['summary'][0]['data_as_of']
    assert sum(r['live_postings'] for r in dataset['role_demand_daily'] if r['date_day'] == latest) == dataset['summary'][0]['live_in_scope_latest_day']
    save('jobs', dataset)
elif args.one == 'incidents':
    import pandas as pd
    folder = sources / 'incidents-source'
    sys.path.insert(0, str(folder))
    from src import cleaning
    from src.kpis import headline_kpis
    from src.config import RESPONSE_SLA_MINUTES
    try:
        frame = cleaning.clean()
    except TypeError as error:
        if 'string dtypes are not allowed' not in str(error):
            raise
        # The upstream selector includes "str", which is accepted by newer
        # pandas but rejected by pandas 2. CSV text columns here are object
        # dtype. Adapt only that selector, retaining the same normalisation.
        def normalise_pandas2(frame):
            import numpy as np
            frame = frame.copy()
            for column in frame.select_dtypes(include=['object', 'string']):
                frame[column] = frame[column].str.strip()
            for column, mapping in cleaning.CATEGORY_FIXES.items():
                frame[column] = frame[column].replace(mapping)
            frame['source_country'] = frame['source_country'].replace('Unknown', np.nan)
            frame['department'] = frame['department'].replace('N/A', np.nan)
            return frame
        cleaning.standardise_categories = normalise_pandas2
        frame = cleaning.clean()
    summary = headline_kpis(frame)
    original_summary = json.loads((folder / 'reports/kpi_summary.json').read_text())
    assert summary['total_incidents'] == original_summary['total_incidents'] == 18000
    assert abs(summary['financial_loss_usd']['total'] - original_summary['financial_loss_usd']['total']) < .001
    assert abs(summary['sla_breach_rate'] - original_summary['sla_breach_rate']) < 1e-12
    columns = ['incident_id', 'timestamp', 'attack_type', 'severity', 'department',
               'attack_vector', 'source_country', 'detection_method', 'time_to_detect_hours',
               'response_time_minutes', 'resolution_time_hours', 'financial_impact_usd',
               'phishing_status', 'risk_score']
    frame['timestamp'] = frame.timestamp.dt.strftime('%Y-%m-%dT%H:%M:%S')
    save('incidents', {'revision': revision(folder), 'columns': columns,
                       'rows': json.loads(frame[columns].to_json(orient='values', double_precision=15)),
                       'summary': summary, 'slaMinutes': RESPONSE_SLA_MINUTES})
elif args.one == 'soc':
    folder = sources / 'soc-source'
    sys.path.insert(0, str(folder))
    from app.service import IncidentService
    from reports.incident_pdf import build_incident_pdf
    service = IncidentService(persist=False)
    cases = []
    pdf_dir = target / 'data/soc-reports'
    for alert in service.list_alerts():
        result = service.investigate(alert.alert_id)
        assert result.evidence and result.citations
        assert all(action.requires_approval for action in result.recommendations)
        build_incident_pdf(result, output_dir=pdf_dir)
        cases.append(result.model_dump(mode='json'))
    save('soc', {'revision': revision(folder), 'cases': cases,
                  'evaluation': json.loads((folder / 'evaluation/results.json').read_text()),
                  'exportedAt': datetime.now(timezone.utc).isoformat()})
