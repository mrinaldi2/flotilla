//! Project and bot requests.

use serde_json::{json, Value};

use std::path::Path;

use crate::activity;
use crate::botmgmt::{self, IdentityEdit};
use crate::db::Actor;
use crate::events::Push;
use crate::projectmgmt;

use super::Conn;

/// How many times an unnamed creation re-picks its placeholder after losing a
/// race for it. Two clients colliding is already unlikely; three colliding on
/// the retry too is not worth planning for beyond a clear error.
const NAME_ATTEMPTS: usize = 3;

impl Conn {
    // ---- projects / bots ----

    /// Allocate the friendly placeholder used by one-click bot creation.
    ///
    /// Only live bots hold a name, so with `n` of them in the project one of
    /// `n + 1` candidates is always free and the loop cannot fall through.
    /// Linked bots hold names too, without counting towards the cap, so the
    /// bound is the bots actually there rather than the cap.
    pub(super) fn default_bot_name(&self, project_id: &str) -> anyhow::Result<String> {
        let live = self.app.db.list_bots(Some(project_id))?.len();
        for number in 1..=live.saturating_add(1) {
            let candidate = if number == 1 {
                "New Bot".to_string()
            } else {
                format!("New Bot {number}")
            };
            if self
                .app
                .db
                .get_bot_by_name(project_id, &candidate)?
                .is_none()
            {
                return Ok(candidate);
            }
        }
        anyhow::bail!("cannot allocate a default bot name in this project")
    }

    pub(super) fn list_projects(&self, req_id: &Value) -> anyhow::Result<()> {
        let projects: Vec<Value> = self
            .app
            .db
            .list_projects()?
            .iter()
            .map(|project| super::project_view(&self.app, project))
            .collect();
        self.send(json!({ "type": "projects", "req_id": req_id, "projects": projects }));
        Ok(())
    }

    pub(super) fn create_project(&self, req_id: &Value, req: &Value) -> anyhow::Result<()> {
        let name = Self::str_field(req, "name")?;
        let Ok(description) = Self::opt_str(req, "description") else {
            self.reply_err(req_id, "invalid_request", "'description' must be a string");
            return Ok(());
        };
        match projectmgmt::create_project(&self.app, name, description) {
            Ok(project) => {
                self.send(json!({
                    "type": "project", "req_id": req_id,
                    "project": super::project_view(&self.app, &project)
                }));
            }
            Err(e) => self.reply_err(req_id, "invalid_request", &e.to_string()),
        }
        Ok(())
    }

    pub(super) fn update_project(&self, req_id: &Value, req: &Value) -> anyhow::Result<()> {
        let project_id = Self::str_field(req, "project_id")?;
        let Some(project) = self.app.db.get_live_project(project_id)? else {
            self.reply_err(req_id, "not_found", "project not found or already deleted");
            return Ok(());
        };
        // Either or both (0.20.0, `project_description`); the name first,
        // so a refused name changes nothing.
        let (Ok(name), Ok(description)) = (
            Self::opt_str(req, "name"),
            Self::opt_str(req, "description"),
        ) else {
            self.reply_err(
                req_id,
                "invalid_request",
                "'name' and 'description' are strings",
            );
            return Ok(());
        };
        if name.is_none() && description.is_none() {
            self.reply_err(req_id, "invalid_request", "give a name or a description");
            return Ok(());
        }
        if let Some(description) = description {
            if let Err(e) = projectmgmt::description(description) {
                self.reply_err(req_id, "invalid_request", &e.to_string());
                return Ok(());
            }
        }
        let mut project = project;
        if let Some(name) = name {
            match projectmgmt::rename_project(&self.app, &project, name) {
                Ok(renamed) => project = renamed,
                Err(e) => {
                    self.reply_err(req_id, "invalid_request", &e.to_string());
                    return Ok(());
                }
            }
        }
        if let Some(description) = description {
            project = projectmgmt::describe_project(&self.app, &project, description)?;
        }
        self.send(json!({
            "type": "project", "req_id": req_id,
            "project": super::project_view(&self.app, &project)
        }));
        Ok(())
    }

    /// A string field that may be left out; `Err` when it is not a string.
    /// An explicit `null` reads as left out.
    fn opt_str<'a>(req: &'a Value, field: &str) -> Result<Option<&'a str>, ()> {
        match req.get(field) {
            None | Some(Value::Null) => Ok(None),
            Some(Value::String(s)) => Ok(Some(s)),
            Some(_) => Err(()),
        }
    }

    /// Delete a project: its rows archived, what it left on disk moved to
    /// the trash. See `projectmgmt::delete_project`.
    pub(super) fn delete_project(&self, req_id: &Value, req: &Value) -> anyhow::Result<()> {
        let project_id = Self::str_field(req, "project_id")?;
        let Some(project) = self.app.db.get_live_project(project_id)? else {
            self.reply_err(req_id, "not_found", "project not found or already deleted");
            return Ok(());
        };
        projectmgmt::delete_project(&self.app, &project, &Actor::User)?;
        self.send(json!({ "type": "ok", "req_id": req_id }));
        Ok(())
    }

    pub(super) fn list_bots(&self, req_id: &Value, req: &Value) -> anyhow::Result<()> {
        let project_id = req.get("project_id").and_then(|v| v.as_str());
        let bots: Vec<Value> = self
            .app
            .db
            .list_bots(project_id)?
            .iter()
            .map(|b| self.bot_json(b))
            .collect();
        self.send(json!({ "type": "bots", "req_id": req_id, "bots": bots }));
        Ok(())
    }

    /// One preview line per bot: the newer of its last Claude Code turn and its
    /// last bus message. Bots that have said nothing yet are simply omitted.
    ///
    /// Answered off the connection's own task. This reads the tail of every
    /// bot's transcript from disk, tens of milliseconds on an idle machine and
    /// far more on a busy one, and a connection handles its frames in order:
    /// left inline it would hold every keystroke typed behind it.
    pub(super) fn list_bot_activity(&self, req_id: &Value, req: &Value) -> anyhow::Result<()> {
        let project_id = req
            .get("project_id")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let app = self.app.clone();
        self.spawn_blocking_reply(req_id, move |req_id| {
            let home = &app.cfg.user_home;
            match app.db.list_bots(project_id.as_deref()) {
                Ok(bots) => {
                    let items: Vec<activity::BotActivity> = bots
                        .iter()
                        .filter_map(|bot| {
                            let workspace = Path::new(&bot.workspace_path);
                            let found = activity::for_bot(&app.db, home, &bot.id, workspace)?;
                            Some(found.for_wire(&bot.id))
                        })
                        .collect();
                    json!({ "type": "bot_activity", "req_id": req_id, "activity": items })
                }
                Err(e) => json!({
                    "type": "error", "req_id": req_id, "code": "internal",
                    "message": e.to_string()
                }),
            }
        });
        Ok(())
    }

    pub(super) fn create_bot(&self, req_id: &Value, req: &Value) -> anyhow::Result<()> {
        // The project's lead from the start (0.20.0, `create_bot_lead`).
        let lead = match req.get("lead") {
            None | Some(Value::Null) => false,
            Some(Value::Bool(lead)) => *lead,
            Some(_) => {
                self.reply_err(req_id, "invalid_request", "'lead' must be true or false");
                return Ok(());
            }
        };
        if let Some(peer_id) = req.get("peer_id").and_then(Value::as_str) {
            return self.create_bot_on_peer(req_id, req, peer_id, lead);
        }
        let project_id = Self::str_field(req, "project_id")?;
        if lead && self.app.db.get_live_project(project_id)?.is_none() {
            self.reply_err(req_id, "not_found", "project not found or already deleted");
            return Ok(());
        }
        let runtime = botmgmt::requested_runtime(req)?.unwrap_or(self.app.cfg.default_bot_runtime);
        // An explicit `null` is how a client with no name to give says so, so
        // it takes the placeholder path rather than failing as a bad string.
        let supplied = match req.get("name") {
            None | Some(Value::Null) => None,
            Some(Value::String(name)) => Some(name.clone()),
            Some(_) => {
                self.reply_err(req_id, "invalid_request", "'name' must be a string");
                return Ok(());
            }
        };
        // Allocating a placeholder and inserting it are separate steps, so
        // another connection can take the name in between. The user never saw
        // that name, so a lost race is retried on a fresh one instead of being
        // reported as a clash.
        let attempts = if supplied.is_some() { 1 } else { NAME_ATTEMPTS };
        for attempt in 1..=attempts {
            let name = match &supplied {
                Some(name) => name.clone(),
                None => match self.default_bot_name(project_id) {
                    Ok(name) => name,
                    Err(e) => {
                        self.reply_err(req_id, "invalid_request", &e.to_string());
                        return Ok(());
                    }
                },
            };
            let edit = IdentityEdit {
                name: Some(&name),
                description: req.get("description").and_then(|v| v.as_str()),
                instructions: req.get("instructions").and_then(|v| v.as_str()),
                avatar: req.get("avatar").and_then(|v| v.as_str()),
            };
            match botmgmt::create_bot_with_runtime(
                &self.app,
                project_id,
                &edit,
                None,
                &Actor::User,
                runtime,
            ) {
                Ok(created) => {
                    if lead {
                        projectmgmt::make_lead(&self.app, project_id, &created.bot.id)?;
                    }
                    self.send(json!({
                        "type": "bot", "req_id": req_id,
                        "bot": self.bot_json(&created.bot)
                    }));
                    return Ok(());
                }
                Err(e) => {
                    let lost_race =
                        attempt < attempts && e.downcast_ref::<botmgmt::NameTaken>().is_some();
                    if !lost_race {
                        self.reply_err(req_id, "invalid_request", &e.to_string());
                        return Ok(());
                    }
                }
            }
        }
        self.reply_err(
            req_id,
            "invalid_request",
            "could not claim a default bot name; try again",
        );
        Ok(())
    }

    pub(super) fn update_bot(&self, req_id: &Value, req: &Value) -> anyhow::Result<()> {
        let bot_id = Self::str_field(req, "bot_id")?;
        let bot = self
            .app
            .db
            .get_live_bot(bot_id)?
            .ok_or_else(|| anyhow::anyhow!("bot not found"))?;
        if crate::peer::remote_bots::is_mirrored(&self.app, &bot) {
            self.update_bot_on_peer(req_id, req, bot);
            return Ok(());
        }
        let edit = IdentityEdit {
            name: req.get("name").and_then(|v| v.as_str()),
            description: req.get("description").and_then(|v| v.as_str()),
            instructions: req.get("instructions").and_then(|v| v.as_str()),
            avatar: req.get("avatar").and_then(|v| v.as_str()),
        };
        match botmgmt::apply_identity_edit(&self.app, &bot, &edit, &Actor::User) {
            Ok(updated) => {
                self.send(
                    json!({ "type": "bot", "req_id": req_id, "bot": self.bot_json(&updated) }),
                );
            }
            Err(e) => self.reply_err(req_id, "invalid_request", &e.to_string()),
        }
        Ok(())
    }

    /// Archive a bot. Users may delete any bot; bots may only delete their own
    /// children, which the MCP path enforces before calling the same code.
    pub(super) fn delete_bot(&self, req_id: &Value, req: &Value) -> anyhow::Result<()> {
        let bot_id = Self::str_field(req, "bot_id")?;
        let reason = req.get("reason").and_then(|v| v.as_str());
        let Some(bot) = self.app.db.get_live_bot(bot_id)? else {
            self.reply_err(req_id, "not_found", "bot not found or already deleted");
            return Ok(());
        };
        if crate::peer::remote_bots::is_mirrored(&self.app, &bot) {
            self.delete_bot_on_peer(req_id, req, bot);
            return Ok(());
        }
        botmgmt::archive_bot(&self.app, &bot, &Actor::User, reason)?;
        self.send(json!({ "type": "ok", "req_id": req_id }));
        Ok(())
    }

    /// Rearrange a project's roster. Order is shared by every client, so it
    /// takes `control` like any other fleet change, and the result is pushed
    /// to everyone rather than only echoed to the caller.
    pub(super) fn reorder_bots(&self, req_id: &Value, req: &Value) -> anyhow::Result<()> {
        let project_id = Self::str_field(req, "project_id")?;
        let Some(ids) = req.get("bot_ids").and_then(Value::as_array) else {
            self.reply_err(req_id, "invalid_request", "'bot_ids' must be an array");
            return Ok(());
        };
        let mut bot_ids = Vec::with_capacity(ids.len());
        for id in ids {
            let Some(id) = id.as_str() else {
                self.reply_err(req_id, "invalid_request", "'bot_ids' must hold strings");
                return Ok(());
            };
            bot_ids.push(id.to_string());
        }
        let bots = self.app.db.reorder_bots(project_id, &bot_ids)?;
        self.app.events.push(Push::BotsReordered {
            project_id: project_id.to_string(),
            bot_ids: bots.iter().map(|bot| bot.id.clone()).collect(),
        });
        let views: Vec<Value> = bots.iter().map(|bot| self.bot_json(bot)).collect();
        self.send(json!({ "type": "bots", "req_id": req_id, "bots": views }));
        Ok(())
    }

    // ---- identity history ----

    pub(super) fn list_bot_revisions(&self, req_id: &Value, req: &Value) -> anyhow::Result<()> {
        let bot_id = Self::str_field(req, "bot_id")?;
        let limit = req.get("limit").and_then(|v| v.as_i64()).unwrap_or(50);
        let revisions = self.app.db.list_bot_revisions(bot_id, limit)?;
        self.send(json!({
            "type": "bot_revisions", "req_id": req_id, "bot_revisions": revisions
        }));
        Ok(())
    }

    /// Undo one identity change. This is the counterweight to bots editing
    /// themselves unsupervised: nothing asks first, but everything is
    /// reversible.
    pub(super) fn revert_bot_revision(&self, req_id: &Value, req: &Value) -> anyhow::Result<()> {
        let revision_id = Self::str_field(req, "revision_id")?;
        match botmgmt::revert_revision(&self.app, revision_id) {
            Ok(bot) => {
                self.send(json!({ "type": "bot", "req_id": req_id, "bot": self.bot_json(&bot) }));
            }
            Err(e) => self.reply_err(req_id, "invalid_request", &e.to_string()),
        }
        Ok(())
    }
}
