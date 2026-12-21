/** First-run tour and the two-question survey. */
import { useState, type ReactElement } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { MAGUA_MARK } from '../magua-mark.ts'
import type { zh } from '../locales.ts'
import {
  completeOnboarding,
  readOnboardingState,
  writeOnboardingState,
  type OnboardingStorage,
  type OnboardingSurvey,
} from './state.ts'
import css from './OnboardingIntro.module.css'

/** Props for the tour. */
export type OnboardingIntroProps = PropsLocale<'magua.home'> & {
  storage?: OnboardingStorage | undefined
  /** Enter the app after the tour is recorded. */
  onDone(): void
}

const PAGES = [
  { title: 'onboarding.intro.p1.title', body: 'onboarding.intro.p1.body' },
  { title: 'onboarding.intro.p2.title', body: 'onboarding.intro.p2.body' },
  { title: 'onboarding.intro.p3.title', body: 'onboarding.intro.p3.body' },
] as const satisfies ReadonlyArray<{ title: keyof typeof zh; body: keyof typeof zh }>

const LAST_PAGE = PAGES.length

const GOALS = [
  { value: 'serial', label: 'onboarding.survey.goal.serial' },
  { value: 'fanfic', label: 'onboarding.survey.goal.fanfic' },
  { value: 'roleplay', label: 'onboarding.survey.goal.roleplay' },
  { value: 'experiment', label: 'onboarding.survey.goal.experiment' },
] as const satisfies ReadonlyArray<{ value: NonNullable<OnboardingSurvey['goal']>; label: keyof typeof zh }>

const EXPERIENCE = [
  { value: 'new', label: 'onboarding.survey.experience.new' },
  { value: 'daily', label: 'onboarding.survey.experience.daily' },
  { value: 'casual', label: 'onboarding.survey.experience.casual' },
] as const satisfies ReadonlyArray<{ value: NonNullable<OnboardingSurvey['experience']>; label: keyof typeof zh }>

function storageOf(storage: OnboardingStorage | undefined): OnboardingStorage | undefined {
  if (storage !== undefined) return storage
  return typeof localStorage === 'undefined' ? undefined : localStorage
}

/**
 * Render the tour pages and the survey.
 * @param props - locale, storage override, and the completion callback.
 * @returns the tour card.
 */
export function OnboardingIntro(props: OnboardingIntroProps): ReactElement {
  const { t, storage, onDone } = props
  const [page, setPage] = useState(0)
  const [goal, setGoal] = useState<OnboardingSurvey['goal']>(undefined)
  const [experience, setExperience] = useState<OnboardingSurvey['experience']>(undefined)

  const finish = (withSurvey: boolean): void => {
    const survey: OnboardingSurvey | undefined = withSurvey && (goal !== undefined || experience !== undefined)
      ? { ...(goal === undefined ? {} : { goal }), ...(experience === undefined ? {} : { experience }) }
      : undefined
    const storageValue = storageOf(storage)
    writeOnboardingState(storageValue, completeOnboarding(readOnboardingState(storageValue), survey, new Date()))
    onDone()
  }

  const last = page === LAST_PAGE

  return (
    <main className={css.page}>
      <section className={css.card} aria-labelledby="onboarding-intro-title">
        <header className={css.header}>
          <img className={css.mark} src={MAGUA_MARK} alt="" draggable={false} />
          {!last && (
            <button type="button" className={css.skip} onClick={() => { setPage(LAST_PAGE) }}>
              {t('onboarding.intro.skip')}
            </button>
          )}
        </header>

        {last
          ? (
            <div className={css.survey}>
              <h1 id="onboarding-intro-title" className={css.title}>{t('onboarding.intro.p4.title')}</h1>
              <p className={css.body}>{t('onboarding.intro.p4.body')}</p>
              <fieldset className={css.fieldset}>
                <legend className={css.legend}>{t('onboarding.survey.goal')}</legend>
                <div className={css.options}>
                  {GOALS.map(option => (
                    <button
                      key={option.value}
                      type="button"
                      className={goal === option.value ? css.optionActive : css.option}
                      aria-pressed={goal === option.value}
                      onClick={() => { setGoal(option.value) }}
                    >
                      {t(option.label)}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset className={css.fieldset}>
                <legend className={css.legend}>{t('onboarding.survey.experience')}</legend>
                <div className={css.options}>
                  {EXPERIENCE.map(option => (
                    <button
                      key={option.value}
                      type="button"
                      className={experience === option.value ? css.optionActive : css.option}
                      aria-pressed={experience === option.value}
                      onClick={() => { setExperience(option.value) }}
                    >
                      {t(option.label)}
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>
          )
          : (
            <>
              <div className={css.illustration} role="img" aria-label={t('onboarding.intro.illustration')}>
                <img src={MAGUA_MARK} alt="" draggable={false} />
              </div>
              <h1 id="onboarding-intro-title" className={css.title}>{t(PAGES[page]?.title ?? PAGES[0].title)}</h1>
              <p className={css.body}>{t(PAGES[page]?.body ?? PAGES[0].body)}</p>
            </>
          )}

        <div className={css.dots} role="group">
          {Array.from({ length: LAST_PAGE + 1 }, (_, index) => (
            <button
              key={index}
              type="button"
              className={index === page ? css.dotActive : css.dot}
              aria-label={`${t('onboarding.intro.dots')} ${index + 1}`}
              aria-current={index === page ? 'step' : undefined}
              onClick={() => { setPage(index) }}
            />
          ))}
        </div>

        <div className={css.actions}>
          <button
            type="button"
            className={css.secondary}
            disabled={page === 0}
            onClick={() => { setPage(value => Math.max(0, value - 1)) }}
          >
            {t('onboarding.intro.prev')}
          </button>
          {last
            ? (
              <>
                <button type="button" className={css.ghost} onClick={() => { finish(false) }}>
                  {t('onboarding.intro.skipSurvey')}
                </button>
                <button type="button" className={css.primary} onClick={() => { finish(true) }}>
                  {t('onboarding.intro.finish')}
                </button>
              </>
            )
            : (
              <button type="button" className={css.primary} onClick={() => { setPage(value => Math.min(LAST_PAGE, value + 1)) }}>
                {t('onboarding.intro.next')}
              </button>
            )}
        </div>
      </section>
    </main>
  )
}
