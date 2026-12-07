'use client';

import React, { useState } from 'react';
import { useLang } from '@/lib/i18n/context';
import {
  INDIA_REGIONS,
  PLACE_OTHER_IN_STATE,
  STATE_OUTSIDE_INDIA,
  composePlaceQuery,
  getRegion,
} from '@/data/india-places';

const inputClass =
  'w-full px-3.5 py-2.5 bg-stone-900 border border-stone-700 rounded-xl text-sm text-white focus:outline-none focus:border-gold';
const subLabelClass = 'block text-[11px] font-semibold text-stone-400 mb-1';

interface BirthPlaceSelectorProps {
  /** Used for element ids; the State select gets exactly this id so an outer <label htmlFor> can target it. */
  idPrefix: string;
  /** Short English/Hindi prefix for aria-labels, e.g. { en: 'Partner 1', hi: 'व्यक्ति 1' }. */
  ariaOwner?: { en: string; hi: string };
  /**
   * Called on every change.
   * placeQuery: composed query ("Varanasi, Uttar Pradesh, India"), '' while incomplete.
   * complete: placeQuery is ready to submit. stateChosen: a state/UT or "outside India" is selected.
   * outside: "Other / Outside India" is selected. needCustom: custom town/city text box is active.
   */
  onChange: (placeQuery: string, complete: boolean, stateChosen: boolean, outside: boolean, needCustom?: boolean) => void;
}

export function BirthPlaceSelector({ idPrefix, ariaOwner, onChange }: BirthPlaceSelectorProps) {
  const { lang } = useLang();
  const L = (en: string, hi: string) => (lang === 'hi' ? hi : en);
  const [stateCode, setStateCode] = useState('');
  const [place, setPlace] = useState('');
  const [custom, setCustom] = useState('');

  const owner = ariaOwner ? `${L(ariaOwner.en, ariaOwner.hi)} ` : '';
  const outside = stateCode === STATE_OUTSIDE_INDIA;
  const region = getRegion(stateCode);
  const showCustom = outside || place === PLACE_OTHER_IN_STATE;

  const emit = (sc: string, pl: string, cu: string) => {
    const q = composePlaceQuery(sc, pl, cu);
    const out = sc === STATE_OUTSIDE_INDIA;
    onChange(q, q.length > 0, sc !== '', out, out || pl === PLACE_OTHER_IN_STATE);
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={idPrefix} className={subLabelClass}>
            {L('State / UT', 'राज्य / केंद्रशासित प्रदेश')}
          </label>
          <select
            id={idPrefix}
            value={stateCode}
            aria-label={`${owner}${L('birth state or union territory', 'जन्म राज्य या केंद्रशासित प्रदेश')}`}
            onChange={(e) => {
              const next = e.target.value;
              setStateCode(next);
              setPlace('');
              setCustom('');
              emit(next, '', '');
            }}
            className={inputClass}
          >
            <option value="">{L('Select state / UT', 'राज्य चुनें')}</option>
            {INDIA_REGIONS.map((r) => (
              <option key={r.code} value={r.code}>
                {lang === 'hi' ? r.nameHi : r.nameEn}
              </option>
            ))}
            <option value={STATE_OUTSIDE_INDIA}>
              {L('Other / Outside India (enter manually)', 'अन्य / भारत से बाहर (मैन्युअल दर्ज करें)')}
            </option>
          </select>
        </div>

        {!outside && (
          <div>
            <label htmlFor={`${idPrefix}-city`} className={subLabelClass}>
              {L('District / City', 'जिला / शहर')}
            </label>
            <select
              id={`${idPrefix}-city`}
              value={place}
              disabled={!region}
              aria-label={`${owner}${L('birth district or city', 'जन्म जिला या शहर')}`}
              onChange={(e) => {
                const next = e.target.value;
                setPlace(next);
                if (next !== PLACE_OTHER_IN_STATE) setCustom('');
                emit(stateCode, next, next === PLACE_OTHER_IN_STATE ? custom : '');
              }}
              className={`${inputClass} disabled:opacity-40`}
            >
              <option value="">
                {region ? L('Select district / city', 'जिला / शहर चुनें') : L('Select state first', 'पहले राज्य चुनें')}
              </option>
              {region?.places.map((p) => (
                <option key={p} value={p} data-no-translate>
                  {p}
                </option>
              ))}
              {region && (
                <option value={PLACE_OTHER_IN_STATE}>
                  {L('Other city / town in this state', 'इस राज्य का अन्य शहर / गाँव')}
                </option>
              )}
            </select>
          </div>
        )}
      </div>

      {showCustom && (
        <div>
          <label htmlFor={`${idPrefix}-custom`} className={subLabelClass}>
            {outside ? L('City / town and country', 'शहर / कस्बा और देश') : L('City / town / village name', 'शहर / कस्बे / गाँव का नाम')}
          </label>
          <input
            id={`${idPrefix}-custom`}
            type="text"
            value={custom}
            maxLength={120}
            autoComplete="off"
            aria-label={`${owner}${L('birth place name', 'जन्म स्थान का नाम')}`}
            onChange={(e) => {
              setCustom(e.target.value);
              emit(stateCode, place, e.target.value);
            }}
            placeholder={
              outside
                ? L('e.g. Kathmandu, Nepal', 'उदा. काठमांडू, नेपाल')
                : L('e.g. your town or village', 'उदा. आपका शहर या गाँव')
            }
            className={inputClass}
          />
        </div>
      )}
    </div>
  );
}
