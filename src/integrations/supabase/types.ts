export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17";
  };
  public: {
    Tables: {
      achievements: {
        Row: {
          key: string;
          unlocked_at: string;
          user_id: string;
          xp: number;
        };
        Insert: {
          key: string;
          unlocked_at?: string;
          user_id: string;
          xp: number;
        };
        Update: {
          key?: string;
          unlocked_at?: string;
          user_id?: string;
          xp?: number;
        };
        Relationships: [];
      };
      ai_suggestions: {
        Row: {
          category: Database["public"]["Enums"]["activity_category"];
          category_key: string | null;
          created_at: string;
          date: string;
          description: string | null;
          end_time: string | null;
          id: string;
          reason: string;
          rule_key: string | null;
          start_time: string | null;
          status: Database["public"]["Enums"]["suggestion_status"];
          title: string;
          user_id: string;
        };
        Insert: {
          category?: Database["public"]["Enums"]["activity_category"];
          category_key?: string | null;
          created_at?: string;
          date: string;
          description?: string | null;
          end_time?: string | null;
          id?: string;
          reason: string;
          rule_key?: string | null;
          start_time?: string | null;
          status?: Database["public"]["Enums"]["suggestion_status"];
          title: string;
          user_id: string;
        };
        Update: {
          category?: Database["public"]["Enums"]["activity_category"];
          category_key?: string | null;
          created_at?: string;
          date?: string;
          description?: string | null;
          end_time?: string | null;
          id?: string;
          reason?: string;
          rule_key?: string | null;
          start_time?: string | null;
          status?: Database["public"]["Enums"]["suggestion_status"];
          title?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      ai_usage: {
        Row: {
          id: string;
          used_at: string;
          user_id: string;
        };
        Insert: {
          id?: string;
          used_at?: string;
          user_id: string;
        };
        Update: {
          id?: string;
          used_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      ask_usage: {
        Row: {
          asked_at: string;
          id: string;
          user_id: string;
        };
        Insert: {
          asked_at?: string;
          id?: string;
          user_id: string;
        };
        Update: {
          asked_at?: string;
          id?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      bills: {
        Row: {
          active: boolean;
          amount: number;
          created_at: string;
          day: number;
          id: string;
          name: string;
          user_id: string;
        };
        Insert: {
          active?: boolean;
          amount: number;
          created_at?: string;
          day: number;
          id?: string;
          name: string;
          user_id: string;
        };
        Update: {
          active?: boolean;
          amount?: number;
          created_at?: string;
          day?: number;
          id?: string;
          name?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      calendar_feeds: {
        Row: {
          created_at: string;
          token: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          token?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          token?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      checklist_runs: {
        Row: {
          checklist_id: string;
          created_at: string;
          date: string;
          done: Json;
          id: string;
          user_id: string;
        };
        Insert: {
          checklist_id: string;
          created_at?: string;
          date: string;
          done?: Json;
          id?: string;
          user_id: string;
        };
        Update: {
          checklist_id?: string;
          created_at?: string;
          date?: string;
          done?: Json;
          id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "checklist_runs_checklist_id_fkey";
            columns: ["checklist_id"];
            isOneToOne: false;
            referencedRelation: "checklists";
            referencedColumns: ["id"];
          },
        ];
      };
      checklists: {
        Row: {
          active: boolean;
          created_at: string;
          group_id: string | null;
          id: string;
          items: Json;
          title: string;
          updated_at: string;
          user_id: string;
          version_label: string;
        };
        Insert: {
          active?: boolean;
          created_at?: string;
          group_id?: string | null;
          id?: string;
          items?: Json;
          title: string;
          updated_at?: string;
          user_id: string;
          version_label?: string;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          group_id?: string | null;
          id?: string;
          items?: Json;
          title?: string;
          updated_at?: string;
          user_id?: string;
          version_label?: string;
        };
        Relationships: [];
      };
      courses: {
        Row: {
          assessments: Json;
          attended: number;
          created_at: string;
          credits: number | null;
          id: string;
          name: string;
          target_pct: number;
          total: number;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          assessments?: Json;
          attended?: number;
          created_at?: string;
          credits?: number | null;
          id?: string;
          name: string;
          target_pct?: number;
          total?: number;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          assessments?: Json;
          attended?: number;
          created_at?: string;
          credits?: number | null;
          id?: string;
          name?: string;
          target_pct?: number;
          total?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      custom_categories: {
        Row: {
          colour: string;
          icon: string | null;
          id: string;
          name: string;
          user_id: string;
        };
        Insert: {
          colour?: string;
          icon?: string | null;
          id?: string;
          name: string;
          user_id: string;
        };
        Update: {
          colour?: string;
          icon?: string | null;
          id?: string;
          name?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      exams_deadlines: {
        Row: {
          created_at: string;
          date: string;
          due_time: string | null;
          id: string;
          priority: number;
          title: string;
          topics: Json;
          type: Database["public"]["Enums"]["deadline_type"];
          user_id: string;
          warn_days: number;
        };
        Insert: {
          created_at?: string;
          date: string;
          due_time?: string | null;
          id?: string;
          priority?: number;
          title: string;
          topics?: Json;
          type?: Database["public"]["Enums"]["deadline_type"];
          user_id: string;
          warn_days?: number;
        };
        Update: {
          created_at?: string;
          date?: string;
          due_time?: string | null;
          id?: string;
          priority?: number;
          title?: string;
          topics?: Json;
          type?: Database["public"]["Enums"]["deadline_type"];
          user_id?: string;
          warn_days?: number;
        };
        Relationships: [];
      };
      expenses: {
        Row: {
          amount: number;
          category: string;
          created_at: string;
          date: string;
          id: string;
          note: string | null;
          user_id: string;
        };
        Insert: {
          amount: number;
          category: string;
          created_at?: string;
          date: string;
          id?: string;
          note?: string | null;
          user_id: string;
        };
        Update: {
          amount?: number;
          category?: string;
          created_at?: string;
          date?: string;
          id?: string;
          note?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      focus_sessions: {
        Row: {
          category_key: string | null;
          created_at: string;
          duration_seconds: number;
          ended_at: string | null;
          id: string;
          label: string | null;
          started_at: string;
          task_id: string | null;
          user_id: string;
        };
        Insert: {
          category_key?: string | null;
          created_at?: string;
          duration_seconds?: number;
          ended_at?: string | null;
          id?: string;
          label?: string | null;
          started_at?: string;
          task_id?: string | null;
          user_id: string;
        };
        Update: {
          category_key?: string | null;
          created_at?: string;
          duration_seconds?: number;
          ended_at?: string | null;
          id?: string;
          label?: string | null;
          started_at?: string;
          task_id?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "focus_sessions_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["id"];
          },
        ];
      };
      food_logs: {
        Row: {
          calories: number;
          created_at: string;
          date: string;
          id: string;
          protein: number;
          title: string;
          user_id: string;
        };
        Insert: {
          calories?: number;
          created_at?: string;
          date: string;
          id?: string;
          protein?: number;
          title: string;
          user_id: string;
        };
        Update: {
          calories?: number;
          created_at?: string;
          date?: string;
          id?: string;
          protein?: number;
          title?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      goals: {
        Row: {
          archived: boolean;
          category: Database["public"]["Enums"]["activity_category"];
          category_key: string | null;
          created_at: string;
          id: string;
          target_unit: string;
          target_value: number;
          user_id: string;
          week_start: string;
        };
        Insert: {
          archived?: boolean;
          category: Database["public"]["Enums"]["activity_category"];
          category_key?: string | null;
          created_at?: string;
          id?: string;
          target_unit?: string;
          target_value: number;
          user_id: string;
          week_start: string;
        };
        Update: {
          archived?: boolean;
          category?: Database["public"]["Enums"]["activity_category"];
          category_key?: string | null;
          created_at?: string;
          id?: string;
          target_unit?: string;
          target_value?: number;
          user_id?: string;
          week_start?: string;
        };
        Relationships: [];
      };
      habit_logs: {
        Row: {
          created_at: string;
          date: string;
          id: string;
          type: string;
          user_id: string;
          value: number;
        };
        Insert: {
          created_at?: string;
          date: string;
          id?: string;
          type: string;
          user_id: string;
          value: number;
        };
        Update: {
          created_at?: string;
          date?: string;
          id?: string;
          type?: string;
          user_id?: string;
          value?: number;
        };
        Relationships: [];
      };
      journal_entries: {
        Row: {
          body: string;
          created_at: string;
          date: string;
          gratitude: string;
          id: string;
          photos: string[];
          updated_at: string;
          user_id: string;
        };
        Insert: {
          body?: string;
          created_at?: string;
          date: string;
          gratitude?: string;
          id?: string;
          photos?: string[];
          updated_at?: string;
          user_id: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          date?: string;
          gratitude?: string;
          id?: string;
          photos?: string[];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      life_goals: {
        Row: {
          area: string;
          created_at: string;
          done_at: string | null;
          due: string | null;
          id: string;
          milestones: Json;
          title: string;
          user_id: string;
        };
        Insert: {
          area: string;
          created_at?: string;
          done_at?: string | null;
          due?: string | null;
          id?: string;
          milestones?: Json;
          title: string;
          user_id: string;
        };
        Update: {
          area?: string;
          created_at?: string;
          done_at?: string | null;
          due?: string | null;
          id?: string;
          milestones?: Json;
          title?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      meals: {
        Row: {
          date: string;
          id: string;
          slot: string;
          title: string;
          user_id: string;
        };
        Insert: {
          date: string;
          id?: string;
          slot: string;
          title: string;
          user_id: string;
        };
        Update: {
          date?: string;
          id?: string;
          slot?: string;
          title?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      mood_entries: {
        Row: {
          created_at: string;
          date: string;
          energy: number | null;
          id: string;
          note: string | null;
          score: number;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          date: string;
          energy?: number | null;
          id?: string;
          note?: string | null;
          score: number;
          user_id: string;
        };
        Update: {
          created_at?: string;
          date?: string;
          energy?: number | null;
          id?: string;
          note?: string | null;
          score?: number;
          user_id?: string;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          created_at: string;
          id: string;
          message: string | null;
          scheduled_for: string;
          status: Database["public"]["Enums"]["notification_status"];
          title: string;
          type: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          message?: string | null;
          scheduled_for: string;
          status?: Database["public"]["Enums"]["notification_status"];
          title: string;
          type: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          message?: string | null;
          scheduled_for?: string;
          status?: Database["public"]["Enums"]["notification_status"];
          title?: string;
          type?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          onboarded: boolean;
          preferred_name: string | null;
          priorities: string[];
          role: Database["public"]["Enums"]["user_role"];
          sleep_time: string;
          updated_at: string;
          wake_time: string;
        };
        Insert: {
          created_at?: string;
          id: string;
          name?: string;
          onboarded?: boolean;
          preferred_name?: string | null;
          priorities?: string[];
          role?: Database["public"]["Enums"]["user_role"];
          sleep_time?: string;
          updated_at?: string;
          wake_time?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          onboarded?: boolean;
          preferred_name?: string | null;
          priorities?: string[];
          role?: Database["public"]["Enums"]["user_role"];
          sleep_time?: string;
          updated_at?: string;
          wake_time?: string;
        };
        Relationships: [];
      };
      push_subscriptions: {
        Row: {
          auth: string;
          created_at: string;
          endpoint: string;
          id: string;
          p256dh: string;
          user_id: string;
        };
        Insert: {
          auth: string;
          created_at?: string;
          endpoint: string;
          id?: string;
          p256dh: string;
          user_id: string;
        };
        Update: {
          auth?: string;
          created_at?: string;
          endpoint?: string;
          id?: string;
          p256dh?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      reviews: {
        Row: {
          answers: Json;
          id: string;
          period: string;
          starts: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          answers?: Json;
          id?: string;
          period: string;
          starts: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          answers?: Json;
          id?: string;
          period?: string;
          starts?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      shared_days: {
        Row: {
          created_at: string;
          date: string;
          show_titles: boolean;
          token: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          date: string;
          show_titles?: boolean;
          token?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          date?: string;
          show_titles?: boolean;
          token?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      shared_timetables: {
        Row: {
          created_at: string;
          token: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          token?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          token?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      someday_items: {
        Row: {
          created_at: string;
          id: string;
          title: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          title: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          title?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      special_dates: {
        Row: {
          created_at: string;
          day: number;
          id: string;
          kind: string;
          month: number;
          remind_days: number;
          title: string;
          user_id: string;
          year: number | null;
        };
        Insert: {
          created_at?: string;
          day: number;
          id?: string;
          kind?: string;
          month: number;
          remind_days?: number;
          title: string;
          user_id: string;
          year?: number | null;
        };
        Update: {
          created_at?: string;
          day?: number;
          id?: string;
          kind?: string;
          month?: number;
          remind_days?: number;
          title?: string;
          user_id?: string;
          year?: number | null;
        };
        Relationships: [];
      };
      task_series: {
        Row: {
          category: Database["public"]["Enums"]["activity_category"];
          category_key: string | null;
          created_at: string;
          end_time: string | null;
          every_weeks: number;
          id: string;
          materialized_until: string | null;
          nth_of_month: number | null;
          priority: number;
          remind_before: number | null;
          start_time: string | null;
          starts_on: string;
          steps: Json;
          title: string;
          user_id: string;
          weekdays: number[];
        };
        Insert: {
          category?: Database["public"]["Enums"]["activity_category"];
          category_key?: string | null;
          created_at?: string;
          end_time?: string | null;
          every_weeks?: number;
          id?: string;
          materialized_until?: string | null;
          nth_of_month?: number | null;
          priority?: number;
          remind_before?: number | null;
          start_time?: string | null;
          starts_on: string;
          steps?: Json;
          title: string;
          user_id: string;
          weekdays: number[];
        };
        Update: {
          category?: Database["public"]["Enums"]["activity_category"];
          category_key?: string | null;
          created_at?: string;
          end_time?: string | null;
          every_weeks?: number;
          id?: string;
          materialized_until?: string | null;
          nth_of_month?: number | null;
          priority?: number;
          remind_before?: number | null;
          start_time?: string | null;
          starts_on?: string;
          steps?: Json;
          title?: string;
          user_id?: string;
          weekdays?: number[];
        };
        Relationships: [];
      };
      tasks: {
        Row: {
          category: Database["public"]["Enums"]["activity_category"];
          category_key: string | null;
          completed_at: string | null;
          created_at: string;
          date: string;
          deadline_id: string | null;
          depends_on: string | null;
          description: string | null;
          elapsed_seconds: number;
          end_time: string | null;
          estimate_minutes: number | null;
          id: string;
          postpone_count: number;
          priority: number;
          remind_before: number | null;
          resumed_at: string | null;
          series_id: string | null;
          source: Database["public"]["Enums"]["task_source"];
          start_time: string | null;
          started_at: string | null;
          status: Database["public"]["Enums"]["task_status"];
          steps: Json;
          tags: string[];
          title: string;
          updated_at: string;
          user_id: string;
          zone: string | null;
        };
        Insert: {
          category?: Database["public"]["Enums"]["activity_category"];
          category_key?: string | null;
          completed_at?: string | null;
          created_at?: string;
          date: string;
          deadline_id?: string | null;
          depends_on?: string | null;
          description?: string | null;
          elapsed_seconds?: number;
          end_time?: string | null;
          estimate_minutes?: number | null;
          id?: string;
          postpone_count?: number;
          priority?: number;
          remind_before?: number | null;
          resumed_at?: string | null;
          series_id?: string | null;
          source?: Database["public"]["Enums"]["task_source"];
          start_time?: string | null;
          started_at?: string | null;
          status?: Database["public"]["Enums"]["task_status"];
          steps?: Json;
          tags?: string[];
          title: string;
          updated_at?: string;
          user_id: string;
          zone?: string | null;
        };
        Update: {
          category?: Database["public"]["Enums"]["activity_category"];
          category_key?: string | null;
          completed_at?: string | null;
          created_at?: string;
          date?: string;
          deadline_id?: string | null;
          depends_on?: string | null;
          description?: string | null;
          elapsed_seconds?: number;
          end_time?: string | null;
          estimate_minutes?: number | null;
          id?: string;
          postpone_count?: number;
          priority?: number;
          remind_before?: number | null;
          resumed_at?: string | null;
          series_id?: string | null;
          source?: Database["public"]["Enums"]["task_source"];
          start_time?: string | null;
          started_at?: string | null;
          status?: Database["public"]["Enums"]["task_status"];
          steps?: Json;
          tags?: string[];
          title?: string;
          updated_at?: string;
          user_id?: string;
          zone?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "tasks_deadline_id_fkey";
            columns: ["deadline_id"];
            isOneToOne: false;
            referencedRelation: "exams_deadlines";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_depends_on_fkey";
            columns: ["depends_on"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_series_id_fkey";
            columns: ["series_id"];
            isOneToOne: false;
            referencedRelation: "task_series";
            referencedColumns: ["id"];
          },
        ];
      };
      timetable_blocks: {
        Row: {
          created_at: string;
          end_time: string;
          id: string;
          location: string | null;
          locked: boolean;
          rotation: Json | null;
          starts_on: string | null;
          ends_on: string | null;
          start_time: string;
          title: string;
          type: Database["public"]["Enums"]["block_type"];
          updated_at: string;
          user_id: string;
          weekday: number;
        };
        Insert: {
          created_at?: string;
          end_time: string;
          id?: string;
          location?: string | null;
          locked?: boolean;
          rotation?: Json | null;
          starts_on?: string | null;
          ends_on?: string | null;
          start_time: string;
          title: string;
          type?: Database["public"]["Enums"]["block_type"];
          updated_at?: string;
          user_id: string;
          weekday: number;
        };
        Update: {
          created_at?: string;
          end_time?: string;
          id?: string;
          location?: string | null;
          locked?: boolean;
          rotation?: Json | null;
          starts_on?: string | null;
          ends_on?: string | null;
          start_time?: string;
          title?: string;
          type?: Database["public"]["Enums"]["block_type"];
          updated_at?: string;
          user_id?: string;
          weekday?: number;
        };
        Relationships: [];
      };
      trash: {
        Row: {
          data: Json;
          deleted_at: string;
          id: string;
          kind: string;
          user_id: string;
        };
        Insert: {
          data: Json;
          deleted_at?: string;
          id?: string;
          kind: string;
          user_id: string;
        };
        Update: {
          data?: Json;
          deleted_at?: string;
          id?: string;
          kind?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      user_preferences: {
        Row: {
          created_at: string;
          id: string;
          quiet_hours_end: string;
          quiet_hours_start: string;
          reminder_settings: Json;
          suggestion_preferences: Json;
          theme: string;
          ui_preferences: Json;
          updated_at: string;
          user_id: string;
          wellness_preferences: Json;
        };
        Insert: {
          created_at?: string;
          id?: string;
          quiet_hours_end?: string;
          quiet_hours_start?: string;
          reminder_settings?: Json;
          suggestion_preferences?: Json;
          theme?: string;
          ui_preferences?: Json;
          updated_at?: string;
          user_id: string;
          wellness_preferences?: Json;
        };
        Update: {
          created_at?: string;
          id?: string;
          quiet_hours_end?: string;
          quiet_hours_start?: string;
          reminder_settings?: Json;
          suggestion_preferences?: Json;
          theme?: string;
          ui_preferences?: Json;
          updated_at?: string;
          user_id?: string;
          wellness_preferences?: Json;
        };
        Relationships: [];
      };
      workouts: {
        Row: {
          created_at: string;
          date: string;
          effort: number | null;
          id: string;
          kind: string;
          minutes: number;
          note: string | null;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          date: string;
          effort?: number | null;
          id?: string;
          kind: string;
          minutes: number;
          note?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string;
          date?: string;
          effort?: number | null;
          id?: string;
          kind?: string;
          minutes?: number;
          note?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      block_on: {
        Args: {
          b: Database["public"]["Tables"]["timetable_blocks"]["Row"];
          d: string;
        };
        Returns: boolean;
      };
      calendar_feed: { Args: { feed_token: string }; Returns: Json };
      delete_custom_category: {
        Args: { category_uuid: string };
        Returns: undefined;
      };
      finish_live_task: {
        Args: { task_uuid: string; finished_at?: string };
        Returns: {
          category: Database["public"]["Enums"]["activity_category"];
          category_key: string | null;
          completed_at: string | null;
          created_at: string;
          date: string;
          deadline_id: string | null;
          depends_on: string | null;
          description: string | null;
          elapsed_seconds: number;
          end_time: string | null;
          estimate_minutes: number | null;
          id: string;
          postpone_count: number;
          priority: number;
          remind_before: number | null;
          resumed_at: string | null;
          series_id: string | null;
          source: Database["public"]["Enums"]["task_source"];
          start_time: string | null;
          started_at: string | null;
          status: Database["public"]["Enums"]["task_status"];
          steps: Json;
          tags: string[];
          title: string;
          updated_at: string;
          user_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "tasks";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      push_dispatch_batch: { Args: { token: string }; Returns: Json };
      push_forget: {
        Args: { endpoints: string[]; token: string };
        Returns: undefined;
      };
      push_public_key: { Args: never; Returns: string };
      push_store_keys: {
        Args: { private_key: string; public_key: string; token: string };
        Returns: Json;
      };
      push_subscribe: {
        Args: { sub_auth: string; sub_endpoint: string; sub_p256dh: string };
        Returns: undefined;
      };
      shared_day: { Args: { share_token: string }; Returns: Json };
      shared_timetable: { Args: { share_token: string }; Returns: Json };
    };
    Enums: {
      activity_category:
        | "study"
        | "coding"
        | "career"
        | "fitness"
        | "family"
        | "friends"
        | "hobbies"
        | "rest"
        | "personal"
        | "meal"
        | "commute"
        | "other";
      block_type: "class" | "lecture" | "meeting" | "office_hours" | "other";
      deadline_type:
        | "exam"
        | "assignment"
        | "deadline"
        | "event"
        | "submission"
        | "presentation"
        | "interview"
        | "bill"
        | "milestone";
      habit_type: "sleep" | "water" | "exercise";
      notification_status: "scheduled" | "sent" | "cancelled";
      suggestion_status: "pending" | "accepted" | "snoozed" | "dismissed";
      task_source: "manual" | "suggestion" | "exam_plan";
      task_status: "planned" | "done" | "skipped" | "in_progress" | "paused";
      user_role: "student" | "professional";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      activity_category: [
        "study",
        "coding",
        "career",
        "fitness",
        "family",
        "friends",
        "hobbies",
        "rest",
        "personal",
        "meal",
        "commute",
        "other",
      ],
      block_type: ["class", "lecture", "meeting", "office_hours", "other"],
      deadline_type: [
        "exam",
        "assignment",
        "deadline",
        "event",
        "submission",
        "presentation",
        "interview",
        "bill",
        "milestone",
      ],
      habit_type: ["sleep", "water", "exercise"],
      notification_status: ["scheduled", "sent", "cancelled"],
      suggestion_status: ["pending", "accepted", "snoozed", "dismissed"],
      task_source: ["manual", "suggestion", "exam_plan"],
      task_status: ["planned", "done", "skipped", "in_progress", "paused"],
      user_role: ["student", "professional"],
    },
  },
} as const;
