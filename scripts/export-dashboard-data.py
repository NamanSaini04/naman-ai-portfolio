"""Export reproducible browser snapshots from the four project checkouts.

Run with --sources pointing to a directory with postmortem-source,
intrusion-source, fraud-source and sales-source checkouts. Runtime dependencies
are needed only here, never on GitHub Pages: pandas, numpy, scikit-learn,
xgboost, joblib, pyarrow, statsmodels, pydantic.
"""
import argparse
import csv
import json
import subprocess
import sys
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

parser = argparse.ArgumentParser()
parser.add_argument('--sources', type=Path, required=True)
args = parser.parse_args()
sources = args.sources.resolve()
out = Path(__file__).resolve().parents[1] / 'public/dashboards/data'
out.mkdir(parents=True, exist_ok=True)


def revision(folder):
    return subprocess.check_output(['git', '-C', str(folder), 'rev-parse', 'HEAD'], text=True).strip()


def write(name, data):
    text = json.dumps(data, ensure_ascii=False, allow_nan=False, default=str, separators=(',', ':'))
    (out / name).write_text(text + '\n', encoding='utf-8')
    print(name, f'{len(text):,} bytes')


def csv_rows(path):
    with path.open() as handle:
        rows = list(csv.DictReader(handle))
    for row in rows:
        for key, value in row.items():
            try:
                row[key] = float(value) if '.' in value else int(value)
            except ValueError:
                pass
    return rows


intrusion = sources / 'intrusion-source'
write('intrusion.json', {
    'revision': revision(intrusion),
    'models': csv_rows(intrusion / 'dashboard_data/model_performance.csv'),
    'cicids': csv_rows(intrusion / 'dashboard_data/cicids_class_distribution.csv'),
    'unsw': csv_rows(intrusion / 'dashboard_data/unsw_test_distribution.csv'),
    'classes': csv_rows(intrusion / 'dashboard_data/unsw_rf_attack_specific.csv'),
})

# Evaluate the original saved model once. The public site recomputes counts and
# illustrative costs from these recorded scores; it never loads a model or key.
import joblib
from sklearn.metrics import average_precision_score, roc_auc_score, precision_recall_curve

fraud = sources / 'fraud-source'
test = pd.read_parquet(fraud / 'data/processed/test.parquet')
model = joblib.load(fraud / 'models/best_xgboost.joblib')
y = test['Class'].to_numpy()
scores = model.predict_proba(test.drop(columns='Class'))[:, 1]
thresholds = []
for threshold in np.round(np.arange(.01, 1, .01), 2):
    predicted = scores >= threshold
    tp = int(((y == 1) & predicted).sum())
    fp = int(((y == 0) & predicted).sum())
    thresholds.append({'threshold': float(threshold), 'tp': tp, 'fp': fp,
                       'fn': int(y.sum()) - tp, 'tn': int((y == 0).sum()) - fp})
cost_point = thresholds[11]
assert (cost_point['tp'], cost_point['fp'], cost_point['fn']) == (80, 39, 15), cost_point
precision, recall, _ = precision_recall_curve(y, scores)
curve_indices = np.unique(np.r_[np.linspace(0, len(recall) - 1, 160, dtype=int),
                                np.where(np.diff(recall) != 0)[0]])
sample_indices = np.unique(np.r_[np.where(y == 1)[0][:20],
                                 np.where((y == 0) & (scores >= .12))[0][:20],
                                 np.where((y == 0) & (scores < .12))[0][:20]])
samples = [{'id': int(i), 'amount': round(float(test.iloc[i]['Amount']), 2),
            'seconds': round(float(test.iloc[i]['Time']), 2),
            'probability': float(scores[i]), 'actual': int(y[i])} for i in sample_indices]
write('fraud.json', {'revision': revision(fraud), 'testCount': len(y), 'fraudCount': int(y.sum()),
                     'prAuc': float(average_precision_score(y, scores)),
                     'rocAuc': float(roc_auc_score(y, scores)),
                     'models': csv_rows(fraud / 'reports/model_comparison.csv'),
                     'thresholds': thresholds, 'samples': samples,
                     'curve': [[round(float(recall[i]), 5), round(float(precision[i]), 5)] for i in curve_indices]})

# Preserve source KPI precision and remove unused customer names from the bundle.
sales = sources / 'sales-source'
df = pd.read_csv(sales / 'data/processed/clean_data.csv', parse_dates=['order_date'])
columns = ['order_id', 'order_date', 'customer_id', 'segment', 'region', 'category',
           'sub_category', 'product_name', 'sales', 'profit', 'quantity', 'discount']
rows = df[columns].copy()
rows['order_date'] = rows['order_date'].dt.strftime('%Y-%m-%d')
for field in ['sales', 'profit']:
    rows[field] = rows[field].round(5)
sys.path.insert(0, str(sales))
from src.forecasting import auto_forecast, monthly_revenue_series
forecast = auto_forecast(monthly_revenue_series(df), horizon=24)
assert forecast['ok']
forecast_data = {'method': forecast['method'], 'rmse': forecast['rmse'],
                 'backtestMape': forecast['backtest_mape'],
                 'points': [[date.strftime('%Y-%m'), round(float(value), 2)]
                            for date, value in forecast['forecast'].items()]}
write('sales.json', {'revision': revision(sales), 'columns': columns, 'rows': rows.values.tolist(),
                     'forecast': forecast_data,
                     'totals': {'revenue': float(df.sales.sum()), 'profit': float(df.profit.sum()),
                                'orders': int(df.order_id.nunique()), 'customers': int(df.customer_id.nunique())}})

# Run the original independent verifier, then export its recorded check results
# alongside the original saved JSON, evidence records and Markdown report.
sys.path.insert(0, str(sources / 'postmortem-source/src'))
from pmgen import dashboard_data as dd
postmortem = sources / 'postmortem-source'
reports_dir = postmortem / 'docs/sample_reports/phase8'
incidents = []
for incident, report in dd.load_reports(reports_dir).items():
    bundle = dd.load_bundle(report, postmortem / 'data/incidents')
    assert bundle.check.ok, incident
    incidents.append({'report': report.model_dump(mode='json'),
                      'overview': dd.overview(report), 'timeline': dd.timeline_rows(report),
                      'evidence': dd.evidence_rows(report, bundle.evidence_dir),
                      'attack': dd.attack_rows(report), 'actions': dd.action_rows(report),
                      'durations': dd.duration_rows(report), 'scores': dd.score_rows(bundle.score),
                      'verification': asdict(bundle.check),
                      'markdown': (reports_dir / f'{incident}_postmortem.md').read_text()})
write('postmortem.json', {'revision': revision(postmortem), 'incidents': incidents})
write('manifest.json', {'exportedAt': datetime.now(timezone.utc).isoformat(),
                         'mode': 'Versioned historical snapshots',
                         'sources': {key: revision(sources / f'{key}-source')
                                     for key in ['postmortem', 'intrusion', 'fraud', 'sales']}})
