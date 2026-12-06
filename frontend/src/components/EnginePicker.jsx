import { useSyncExternalStore } from 'react';
import { MODEL, cancelLoad, getState, load, subscribe } from '../engines/ondevice.js';
import { loadKey } from '../engines/server.js';
import { Icon, Modal } from './ui.jsx';

const ICONS = { mock: 'script', ondevice: 'chip', byok: 'key' };

export function useOnDevice() {
  return useSyncExternalStore(subscribe, getState);
}

function OnDevicePanel({ selected }) {
  const state = useOnDevice();
  if (state.status === 'ready') {
    return (
      <p className="engine-state engine-state-ok">
        <Icon name="check" size={16} /> {MODEL.name} is loaded and ready on this device.
      </p>
    );
  }
  if (state.status === 'downloading') {
    return (
      <div className="engine-state">
        <label className="progress-label" htmlFor="ondevice-progress">
          <span>{state.cached ? 'Loading the model' : 'Downloading the model'}</span>
          <span className="num">{Math.round(state.progress * 100)}%</span>
        </label>
        <progress id="ondevice-progress" max="1" value={state.progress} />
        <p className="quiet">{state.detail}. You can close this panel; it carries on in the background.</p>
        <button type="button" className="btn btn-small" onClick={cancelLoad}>
          Cancel download
        </button>
      </div>
    );
  }
  if (state.status === 'unsupported') {
    return (
      <div className="engine-state engine-state-warn" role="status">
        <p>
          <strong>Your browser or device can't run this.</strong> {state.reason}
        </p>
        <p className="quiet">The demo assistant works everywhere.</p>
        {state.soft ? (
          <button type="button" className="btn btn-small" onClick={() => load({ force: true })}>
            Try anyway
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div className="engine-state">
      {state.status === 'error' ? (
        <p className="engine-error" role="alert">
          {state.reason}
        </p>
      ) : null}
      {selected ? (
        <button type="button" className="btn btn-primary btn-small" onClick={() => load()}>
          <Icon name="download" size={16} />
          {state.status === 'error' ? 'Try again' : state.cached ? 'Load the model (already downloaded)' : `Download and run (about ${MODEL.downloadMB} MB)`}
        </button>
      ) : null}
      <p className="quiet">
        {MODEL.name}, a small open model. Needs WebGPU: a recent Chrome or Edge on a laptop or desktop. Expect short, modest answers.
      </p>
    </div>
  );
}

export default function EnginePicker({ engines, value, onChange, onClose, onOpenSettings }) {
  return (
    <Modal title="Choose an engine" onClose={onClose}>
      <p className="modal-lead">The engine answers this conversation. You can switch at any time; history stays the same.</p>
      <div className="engine-list" role="radiogroup" aria-label="Engine">
        {engines.map((engine) => {
          const selected = engine.id === value;
          const off = engine.available === false;
          const needsKey = engine.id === 'byok' && !off && !engine.server_key && !loadKey().api_key;
          return (
            <div key={engine.id} className={`engine${selected ? ' is-selected' : ''}${off ? ' is-off' : ''}`}>
              <button type="button" role="radio" aria-checked={selected} disabled={off} className="engine-pick" onClick={() => onChange(engine.id)}>
                <span className="engine-icon">
                  <Icon name={ICONS[engine.id]} size={20} />
                </span>
                <span className="engine-text">
                  <span className="engine-name">
                    {engine.name} <span className="tag">{engine.tag}</span>
                  </span>
                  <span className="engine-summary">{engine.summary}</span>
                </span>
                <span className="engine-radio" aria-hidden="true" />
              </button>
              {engine.id === 'ondevice' ? <OnDevicePanel selected={selected} /> : null}
              {engine.id === 'byok' && off ? <p className="engine-state engine-state-warn">Off in the demo. {engine.note}</p> : null}
              {engine.id === 'byok' && !off && selected ? (
                <p className="engine-state">
                  {engine.note}{' '}
                  {needsKey || !engine.server_key ? (
                    <button type="button" className="link" onClick={onOpenSettings}>
                      {needsKey ? 'Add your key in Settings' : 'Change it in Settings'}
                    </button>
                  ) : null}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}
