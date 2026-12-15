# QuestBot Mini App V2

The existing Mini App remains the default for everyone. Only Telegram account ID `8318167529` is redirected from `index.html` to `questbot-v2.html`. The old `js/app.js`, original CSS, badge art, and art manager remain in place.

## V2 screens
- Quests: current quests, a new choice of three regular quests and a possible extra quest.
- Dice: three preview rerolls; extra quest cards are kept when regular quests are rerolled.
- History: completed and failed quests.
- Achievements: current QuestBot achievements. Anything with `is_past=True` is excluded.
- Profile: Telegram nickname and ID, points, completed/failed counts, role, active achievement, gifts.

## Important deployment steps
The new static files are committed to GitHub. To make the screens load live QuestBot data:
1. Deploy the companion Python file `questbot_updated_ranking_miniapp.py` to the existing QuestBot Render service, keeping the same database and environment variables.
2. Copy the updated `apps-script/Code.gs` to the existing Apps Script project and redeploy it as a new Web App version.
3. GitHub Pages serves the new interface after the repository's normal Pages deployment finishes.

The owner account is service-only in the current season. Its app therefore runs the quest-choice flow in preview mode: cards and dice use the live QuestBot generator, but accepting a quest does not write anything to the database or affect the rating.
