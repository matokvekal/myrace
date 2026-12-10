/**
 * Broadcast Studio: Race Planner (entry), Rider Profiles, Advertisements, Activity Log.
 * Access is an organization membership with Studio permissions, checked by the server.
 */
import React, { useState } from "react";
import { Link, NavLink, Navigate, Route, Routes } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { studio } from "./api";
import { Ads } from "./Ads";
import { Log } from "./Log";
import { Planner } from "./Planner";
import { Riders } from "./Riders";
import { Loading, useLoad } from "./ui";
import styles from "./studio.module.css";

const ORG_KEY = "commissaire.studio.org";

export default function StudioPage() {
  const { t } = useTranslation();
  const me = useLoad(() => studio.me(), "me");
  const [chosen, setChosen] = useState(() => localStorage.getItem(ORG_KEY));
  const orgs = me.data?.orgs ?? [];
  const org = orgs.find((o) => o.accountId === chosen) ?? orgs[0];

  const links = [
    { to: "/studio", label: t("studio.nav.planner", "Race Planner"), show: true },
    { to: "/studio/riders", label: t("studio.nav.riders", "Rider Profiles"), show: !!org?.canRiderContent },
    { to: "/studio/ads", label: t("studio.nav.ads", "Advertisements"), show: !!org },
    { to: "/studio/log", label: t("studio.nav.log", "Activity Log"), show: !!org },
  ];

  return (
    <div className={styles.root} data-testid="studio">
      <header className={styles.header}>
        <div className={styles.bar}>
          <span className={styles.brand}>{t("studio.title", "Broadcast Studio")}</span>
          <nav className={styles.nav}>
            {org && links.filter((l) => l.show).map((l) => <NavLink key={l.to} to={l.to} end>{l.label}</NavLink>)}
          </nav>
          {orgs.length > 1 ? (
            <select
              aria-label={t("studio.org", "Organization")}
              value={org?.accountId}
              onChange={(e) => {
                localStorage.setItem(ORG_KEY, e.target.value);
                setChosen(e.target.value);
              }}
            >
              {orgs.map((o) => <option key={o.accountId} value={o.accountId}>{o.name}</option>)}
            </select>
          ) : (
            <span className={styles.muted} dir="auto">{org?.name}</span>
          )}
          <Link to="/main">{t("studio.back", "My Races")}</Link>
        </div>
      </header>
      <main className={styles.main}>
        {!me.data ? (
          <Loading error={me.error} />
        ) : !org ? (
          <div className={styles.card}>
            <h1>{t("studio.noAccessTitle", "No Studio access")}</h1>
            <p>{t("studio.noAccess", "Your account has no Broadcast Studio permission in any organization. Ask the organization to grant it.")}</p>
          </div>
        ) : (
          // Keyed by organization: nothing loaded for one is ever shown for another.
          <Routes key={org.accountId}>
            <Route path="/" element={<Planner org={org} />} />
            {org.canRiderContent && <Route path="riders" element={<Riders org={org} />} />}
            <Route path="ads" element={<Ads org={org} />} />
            <Route path="log" element={<Log org={org} />} />
            <Route path="*" element={<Navigate to="/studio" replace />} />
          </Routes>
        )}
      </main>
    </div>
  );
}
