// Default content, inserted on first sign-in. Everything is editable in the app.
// Aligned with the "Ben's goals" page (30 Dec 2026).
window.GOALS_SEED = {
  goals: [
    { key: "overall", level: "overall", area: "Projects", title: "Understand deeply what I'm doing, keep my focus, improve my memory and executive control, and stick with my projects until they're finished, so I have complete work to show others and to look back on myself." },

    { key: "h_two", level: "habit", area: "Projects", title: "No more than 2 active projects at a time" },
    { key: "h_done", level: "habit", area: "Projects", title: "Write a short 'done' definition before starting a project" },
    { key: "h_wrap", level: "habit", area: "Projects", title: "Write a short wrap-up (what, why, what I learned) when a project ends" },

    { key: "y_role", level: "year", area: "Work", title: "Land a role in UI/UX design or applied AI in business", notes: "Wellington Central or remote; open to any IT work" },
    { key: "y_agentic", level: "year", area: "Education", title: "Learn agentic workflows for business automation" },
    { key: "y_ml1", level: "year", area: "Education", title: "Get a better grasp of optimization and technical ML concepts", notes: "Step 1 of the learning path" },
    { key: "y_ml2", level: "year", area: "Education", title: "Understand what makes current models good at different things, such as agentic workflows", notes: "Step 2; builds on step 1" },
    { key: "y_ml3", level: "year", area: "Education", title: "Learn about symbolic and embodied AI and the path to a true general, human-like learner", notes: "Step 3; builds on steps 1 and 2" },
    { key: "y_names", level: "year", area: "Education", title: "Get better at learning and remembering names (places, people, authors, philosophers, films)" },
    { key: "y_read", level: "year", area: "Lifestyle", title: "Read books more often" },
    { key: "y_strength", level: "year", area: "Health", title: "Do strength training and exercise more often" },
    { key: "y_budget", level: "year", area: "Money", title: "Make budgets and stick to them" },
    { key: "y_agents", level: "year", area: "Projects", title: "Run a lean agent team that adapts to your goals", notes: "Weekly Monday check-in" },
    { key: "y_trades", level: "year", area: "Projects", title: "Explore the trades job-predictor business idea", notes: "Suggested on the goals page; best pick from the 5 Dec research" },

    { key: "m_job", level: "month", area: "Work", title: "Be ready to start a new job from about 20 January", notes: "Online interviews until 20 Jan, in person after" },
    { key: "m_winz", level: "month", area: "Work", title: "Work and Income appointment", notes: "Wed 20 Jan, 10:00 AM" },
    { key: "m_graph", level: "month", area: "Education", title: "Prototype a context graph in Supabase Postgres", notes: "Suggested on the goals page; portfolio piece" },
    { key: "m_trip", level: "month", area: "Lifestyle", title: "Sri Lanka trip with your partner", notes: "5 to 18 Jan: Hikkaduwa, Ahangama, Hiriketiya" },
    { key: "m_obsidian", level: "month", area: "Lifestyle", title: "Sync your Obsidian vault to your phone for free" },
    { key: "m_pentagon", level: "month", area: "Projects", title: "Get feedback on Pentagon Bluff and tune the bots", notes: "Suggested on the goals page" },
    { key: "m_budget", level: "month", area: "Money", title: "Set a monthly budget, including a Sri Lanka trip budget", notes: "Suggested on the goals page" }
  ],
  targets: [
    { name: "Strength sessions", target_count: 3, kind: "count", area: "Health", goal: "y_strength" },
    { name: "Read 20 min a day", target_count: 7, kind: "daily", area: "Lifestyle", goal: "y_read" },
    { name: "Review name flashcards", target_count: 7, kind: "daily", area: "Education", goal: "y_names" },
    { name: "Weekly budget check", target_count: 1, kind: "count", area: "Money", goal: "y_budget" },
    { name: "Learning session on the ML path", target_count: 1, kind: "count", area: "Education", goal: "y_ml1" },
    { name: "Shortlist job openings and tidy the portfolio", target_count: 1, kind: "count", area: "Work", goal: "y_role" },
    { name: "Plan partner's birthday night near Ahangama", target_count: 1, kind: "count", area: "Lifestyle", goal: "m_trip" }
  ]
};
