export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      canteen_applications: {
        Row: {
          address: string | null
          latitude: number | null
          longitude: number | null
          campus_location: string
          canteen_name: string
          contact_email: string
          created_at: string
          fssai_license: string | null
          fssai_license_document_path: string | null
          id: string
          notes: string | null
          owner_id_proof: string | null
          owner_id_document_path: string | null
          owner_name: string
          owner_phone: string
          photo_path: string | null
          reviewed_at: string | null
          status: string
          university_name: string
        }
        Insert: {
          address?: string | null
          latitude?: number | null
          longitude?: number | null
          campus_location: string
          canteen_name: string
          contact_email: string
          created_at?: string
          fssai_license?: string | null
          fssai_license_document_path?: string | null
          id?: string
          notes?: string | null
          owner_id_proof?: string | null
          owner_id_document_path?: string | null
          owner_name: string
          owner_phone: string
          photo_path?: string | null
          reviewed_at?: string | null
          status?: string
          university_name: string
        }
        Update: {
          address?: string | null
          latitude?: number | null
          longitude?: number | null
          campus_location?: string
          canteen_name?: string
          contact_email?: string
          created_at?: string
          fssai_license?: string | null
          fssai_license_document_path?: string | null
          id?: string
          notes?: string | null
          owner_id_proof?: string | null
          owner_id_document_path?: string | null
          owner_name?: string
          owner_phone?: string
          photo_path?: string | null
          reviewed_at?: string | null
          status?: string
          university_name?: string
        }
        Relationships: []
      }
      canteen_owner_credentials: {
        Row: {
          canteen_id: string
          code_hash: string
          code_salt: string
          created_at: string
          login_id: string
        }
        Insert: {
          canteen_id: string
          code_hash: string
          code_salt: string
          created_at?: string
          login_id: string
        }
        Update: {
          canteen_id?: string
          code_hash?: string
          code_salt?: string
          created_at?: string
          login_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "canteen_owner_credentials_canteen_id_fkey"
            columns: ["canteen_id"]
            isOneToOne: true
            referencedRelation: "canteens"
            referencedColumns: ["id"]
          },
        ]
      }
      canteen_owner_login_limits: {
        Row: {
          attempts: number
          blocked_until: string | null
          key_hash: string
          window_started_at: string
        }
        Insert: {
          attempts?: number
          blocked_until?: string | null
          key_hash: string
          window_started_at?: string
        }
        Update: {
          attempts?: number
          blocked_until?: string | null
          key_hash?: string
          window_started_at?: string
        }
        Relationships: []
      }
      canteen_templates: {
        Row: {
          banner_crop_x: number
          banner_crop_y: number
          banner_crop_zoom: number
          banner_image_url: string | null
          canteen_id: string
          description: string
          heading: string
          id: string
          updated_at: string
        }
        Insert: {
          banner_crop_x?: number
          banner_crop_y?: number
          banner_crop_zoom?: number
          banner_image_url?: string | null
          canteen_id: string
          description?: string
          heading?: string
          id?: string
          updated_at?: string
        }
        Update: {
          banner_crop_x?: number
          banner_crop_y?: number
          banner_crop_zoom?: number
          banner_image_url?: string | null
          canteen_id?: string
          description?: string
          heading?: string
          id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "canteen_templates_canteen_id_fkey"
            columns: ["canteen_id"]
            isOneToOne: true
            referencedRelation: "canteens"
            referencedColumns: ["id"]
          },
        ]
      }
      canteen_location_requests: {
        Row: {
          address: string
          canteen_id: string
          created_at: string
          id: string
          latitude: number
          longitude: number
          requested_by: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
        }
        Insert: {
          address: string
          canteen_id: string
          created_at?: string
          id?: string
          latitude: number
          longitude: number
          requested_by: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          address?: string
          canteen_id?: string
          created_at?: string
          id?: string
          latitude?: number
          longitude?: number
          requested_by?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "canteen_location_requests_canteen_id_fkey"
            columns: ["canteen_id"]
            isOneToOne: false
            referencedRelation: "canteens"
            referencedColumns: ["id"]
          },
        ]
      }
      user_favourites: {
        Row: {
          created_at: string
          menu_item_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          menu_item_id: string
          user_id?: string
        }
        Update: {
          created_at?: string
          menu_item_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_favourites_menu_item_id_fkey"
            columns: ["menu_item_id"]
            isOneToOne: false
            referencedRelation: "menu_items"
            referencedColumns: ["id"]
          },
        ]
      }
      canteens: {
        Row: {
          parcel_charge: number
          collection_mode: string
          address: string | null
          latitude: number | null
          longitude: number | null
          location_approved_at: string | null
          location_approved_by: string | null
          application_id: string | null
          availability_mode: string
          campus_location: string
          code: string
          contact_email: string
          created_at: string
          id: string
          is_active: boolean
          name: string
          operating_hours: Json
          owner_user_id: string | null
          timezone: string
          university_name: string
          visibility: string
        }
        Insert: {
          parcel_charge?: number
          collection_mode?: string
          address?: string | null
          latitude?: number | null
          longitude?: number | null
          location_approved_at?: string | null
          location_approved_by?: string | null
          application_id?: string | null
          availability_mode?: string
          campus_location: string
          code: string
          contact_email: string
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          operating_hours?: Json
          owner_user_id?: string | null
          timezone?: string
          university_name: string
          visibility?: string
        }
        Update: {
          parcel_charge?: number
          collection_mode?: string
          address?: string | null
          latitude?: number | null
          longitude?: number | null
          location_approved_at?: string | null
          location_approved_by?: string | null
          application_id?: string | null
          availability_mode?: string
          campus_location?: string
          code?: string
          contact_email?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          operating_hours?: Json
          owner_user_id?: string | null
          timezone?: string
          university_name?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "canteens_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "canteen_applications"
            referencedColumns: ["id"]
          },
        ]
      }
      coupon_redemptions: {
        Row: {
          coupon_id: string
          created_at: string
          discount: number
          id: string
          order_id: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          coupon_id: string
          created_at?: string
          discount: number
          id?: string
          order_id: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          coupon_id?: string
          created_at?: string
          discount?: number
          id?: string
          order_id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coupon_redemptions_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coupon_redemptions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      coupons: {
        Row: {
          active: boolean
          canteen_id: string | null
          code: string
          created_at: string
          description: string
          discount_type: string
          discount_value: number
          eligible_roles: string[] | null
          expires_at: string | null
          first_order_only: boolean
          id: string
          max_discount: number | null
          min_order_value: number
          per_user_limit: number
          starts_at: string | null
          usage_limit: number | null
        }
        Insert: {
          active?: boolean
          canteen_id?: string | null
          code: string
          created_at?: string
          description?: string
          discount_type: string
          discount_value: number
          eligible_roles?: string[] | null
          expires_at?: string | null
          first_order_only?: boolean
          id?: string
          max_discount?: number | null
          min_order_value?: number
          per_user_limit?: number
          starts_at?: string | null
          usage_limit?: number | null
        }
        Update: {
          active?: boolean
          canteen_id?: string | null
          code?: string
          created_at?: string
          description?: string
          discount_type?: string
          discount_value?: number
          eligible_roles?: string[] | null
          expires_at?: string | null
          first_order_only?: boolean
          id?: string
          max_discount?: number | null
          min_order_value?: number
          per_user_limit?: number
          starts_at?: string | null
          usage_limit?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "coupons_canteen_id_fkey"
            columns: ["canteen_id"]
            isOneToOne: false
            referencedRelation: "canteens"
            referencedColumns: ["id"]
          },
        ]
      }
      email_logs: {
        Row: {
          attempts: number
          created_at: string
          error: string | null
          id: string
          kind: string
          recipient: string
          ref_id: string | null
          status: string
          subject: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          error?: string | null
          id?: string
          kind: string
          recipient: string
          ref_id?: string | null
          status: string
          subject: string
        }
        Update: {
          attempts?: number
          created_at?: string
          error?: string | null
          id?: string
          kind?: string
          recipient?: string
          ref_id?: string | null
          status?: string
          subject?: string
        }
        Relationships: []
      }
      food_scans: {
        Row: {
          calories: number | null
          carbs_g: number | null
          confidence: string
          created_at: string
          fat_g: number | null
          fibre_g: number | null
          fdc_id: number | null
          food_name: string
          id: string
          notes: string
          portion: string
          portion_g: number | null
          nutrition_reference: string | null
          nutrition_source: string | null
          protein_g: number | null
          scan_group_id: string | null
          sugar_g: number | null
          user_id: string
        }
        Insert: {
          calories?: number | null
          carbs_g?: number | null
          confidence?: string
          created_at?: string
          fat_g?: number | null
          fibre_g?: number | null
          fdc_id?: number | null
          food_name: string
          id?: string
          notes?: string
          portion?: string
          portion_g?: number | null
          nutrition_reference?: string | null
          nutrition_source?: string | null
          protein_g?: number | null
          scan_group_id?: string | null
          sugar_g?: number | null
          user_id: string
        }
        Update: {
          calories?: number | null
          carbs_g?: number | null
          confidence?: string
          created_at?: string
          fat_g?: number | null
          fibre_g?: number | null
          fdc_id?: number | null
          food_name?: string
          id?: string
          notes?: string
          portion?: string
          portion_g?: number | null
          nutrition_reference?: string | null
          nutrition_source?: string | null
          protein_g?: number | null
          scan_group_id?: string | null
          sugar_g?: number | null
          user_id?: string
        }
        Relationships: []
      }
      menu_items: {
        Row: {
          available: boolean
          canteen_id: string
          category: string
          counter: string
          created_at: string
          description: string
          id: string
          image: string
          name: string
          prep_minutes: number
          price: number
          stock: number | null
          tag: string | null
          updated_at: string
          veg: boolean
        }
        Insert: {
          available?: boolean
          canteen_id: string
          category?: string
          counter?: string
          created_at?: string
          description?: string
          id?: string
          image?: string
          name: string
          prep_minutes?: number
          price: number
          stock?: number | null
          tag?: string | null
          updated_at?: string
          veg?: boolean
        }
        Update: {
          available?: boolean
          canteen_id?: string
          category?: string
          counter?: string
          created_at?: string
          description?: string
          id?: string
          image?: string
          name?: string
          prep_minutes?: number
          price?: number
          stock?: number | null
          tag?: string | null
          updated_at?: string
          veg?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "menu_items_canteen_id_fkey"
            columns: ["canteen_id"]
            isOneToOne: false
            referencedRelation: "canteens"
            referencedColumns: ["id"]
          },
        ]
      }
      order_print_events: {
        Row: {
          bill_snapshot: Json
          canteen_id: string
          confirmed_at: string
          created_at: string
          id: string
          order_id: string
          order_number: string
          order_status: string
          order_type: string
          owner_user_id: string
          paper_width: string
          payment_method: string
          payment_status: string
        }
        Insert: {
          bill_snapshot: Json
          canteen_id: string
          confirmed_at?: string
          created_at?: string
          id?: string
          order_id: string
          order_number: string
          order_status: string
          order_type: string
          owner_user_id: string
          paper_width: string
          payment_method: string
          payment_status: string
        }
        Update: {
          bill_snapshot?: Json
          canteen_id?: string
          confirmed_at?: string
          created_at?: string
          id?: string
          order_id?: string
          order_number?: string
          order_status?: string
          order_type?: string
          owner_user_id?: string
          paper_width?: string
          payment_method?: string
          payment_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_print_events_canteen_id_fkey"
            columns: ["canteen_id"]
            isOneToOne: false
            referencedRelation: "canteens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_print_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          parcel_charge: number
          payment_due_at: string | null
          payment_confirmed_by: string | null
          cancel_reason: string | null
          collection_mode: string | null
          counter_parts: Json | null
          collect_by: string | null
          late_since: string | null
          ready_at: string | null
          wait_until: string | null
          canteen_id: string
          completion_workflow: string | null
          food_received_confirmed_at: string | null
          collection_thank_you_seen_at: string | null
          bill_print_confirmed_at: string | null
          bill_print_thank_you_seen_at: string | null
          confirmation_email_sent_at: string | null
          counter: string
          coupon_code: string | null
          coupon_id: string | null
          created_at: string
          customer_name: string
          customer_role: string
          discount: number
          id: string
          idempotency_key: string | null
          lines: Json
          order_number: string
          order_type: string
          paid_at: string | null
          payment: string
          payment_method: string
          payment_status: string
          pickup_code: string
          prep_minutes: number
          preparing_started_at: string | null
          prep_delay_minutes: number
          razorpay_order_id: string | null
          status: string
          subtotal: number
          total: number
          updated_at: string
          user_id: string
        }
        Insert: {
          parcel_charge?: number
          payment_due_at?: string | null
          payment_confirmed_by?: string | null
          cancel_reason?: string | null
          collection_mode?: string | null
          counter_parts?: Json | null
          collect_by?: string | null
          late_since?: string | null
          ready_at?: string | null
          wait_until?: string | null
          canteen_id: string
          completion_workflow?: string | null
          food_received_confirmed_at?: string | null
          collection_thank_you_seen_at?: string | null
          bill_print_confirmed_at?: string | null
          bill_print_thank_you_seen_at?: string | null
          confirmation_email_sent_at?: string | null
          counter: string
          coupon_code?: string | null
          coupon_id?: string | null
          created_at?: string
          customer_name: string
          customer_role?: string
          discount?: number
          id?: string
          idempotency_key?: string | null
          lines: Json
          order_number: string
          order_type?: string
          paid_at?: string | null
          payment: string
          payment_method?: string
          payment_status?: string
          pickup_code: string
          prep_minutes: number
          preparing_started_at?: string | null
          prep_delay_minutes?: number
          razorpay_order_id?: string | null
          status?: string
          subtotal?: number
          total: number
          updated_at?: string
          user_id: string
        }
        Update: {
          parcel_charge?: number
          payment_due_at?: string | null
          payment_confirmed_by?: string | null
          cancel_reason?: string | null
          collection_mode?: string | null
          counter_parts?: Json | null
          collect_by?: string | null
          late_since?: string | null
          ready_at?: string | null
          wait_until?: string | null
          canteen_id?: string
          completion_workflow?: string | null
          food_received_confirmed_at?: string | null
          collection_thank_you_seen_at?: string | null
          bill_print_confirmed_at?: string | null
          bill_print_thank_you_seen_at?: string | null
          confirmation_email_sent_at?: string | null
          counter?: string
          coupon_code?: string | null
          coupon_id?: string | null
          created_at?: string
          customer_name?: string
          customer_role?: string
          discount?: number
          id?: string
          idempotency_key?: string | null
          lines?: Json
          order_number?: string
          order_type?: string
          paid_at?: string | null
          payment?: string
          payment_method?: string
          payment_status?: string
          pickup_code?: string
          prep_minutes?: number
          preparing_started_at?: string | null
          prep_delay_minutes?: number
          razorpay_order_id?: string | null
          status?: string
          subtotal?: number
          total?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_canteen_id_fkey"
            columns: ["canteen_id"]
            isOneToOne: false
            referencedRelation: "canteens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_events: {
        Row: {
          error: string | null
          event_id: string
          event_type: string
          payload: Json
          processed_at: string | null
          razorpay_order_id: string | null
          razorpay_payment_id: string | null
          received_at: string
        }
        Insert: {
          error?: string | null
          event_id: string
          event_type: string
          payload: Json
          processed_at?: string | null
          razorpay_order_id?: string | null
          razorpay_payment_id?: string | null
          received_at?: string
        }
        Update: {
          error?: string | null
          event_id?: string
          event_type?: string
          payload?: Json
          processed_at?: string | null
          razorpay_order_id?: string | null
          razorpay_payment_id?: string | null
          received_at?: string
        }
        Relationships: []
      }
      payments: {
        Row: {
          amount_paise: number
          created_at: string
          currency: string
          error_code: string | null
          error_description: string | null
          id: string
          method: string | null
          order_id: string
          provider: string
          razorpay_order_id: string
          razorpay_payment_id: string
          signature_verified: boolean
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          amount_paise: number
          created_at?: string
          currency?: string
          error_code?: string | null
          error_description?: string | null
          id?: string
          method?: string | null
          order_id: string
          provider?: string
          razorpay_order_id: string
          razorpay_payment_id: string
          signature_verified?: boolean
          status: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_paise?: number
          created_at?: string
          currency?: string
          error_code?: string | null
          error_description?: string | null
          id?: string
          method?: string | null
          order_id?: string
          provider?: string
          razorpay_order_id?: string
          razorpay_payment_id?: string
          signature_verified?: boolean
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          current_canteen_id: string | null
          email: string
          full_name: string
          id: string
          registration_number: string | null
          role: string
          welcome_email_sent_at: string | null
        }
        Insert: {
          created_at?: string
          current_canteen_id?: string | null
          email: string
          full_name: string
          id: string
          registration_number?: string | null
          role: string
          welcome_email_sent_at?: string | null
        }
        Update: {
          created_at?: string
          current_canteen_id?: string | null
          email?: string
          full_name?: string
          id?: string
          registration_number?: string | null
          role?: string
          welcome_email_sent_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_current_canteen_id_fkey"
            columns: ["current_canteen_id"]
            isOneToOne: false
            referencedRelation: "canteens"
            referencedColumns: ["id"]
          },
        ]
      }
      refunds: {
        Row: {
          channel: string
          returned_by: string | null
          failure_reason: string | null
          from_app: boolean
          initiated_at: string | null
          processing_at: string | null
          decided_at: string | null
          decided_by: string | null
          due_on: string | null
          invoice_received: boolean
          payment_reference: string | null
          processed_at: string | null
          razorpay_payment_id: string | null
          retry_of: string | null
          source: string
          subscription_id: string | null
          admin_note: string | null
          amount: number
          created_at: string
          id: string
          order_id: string | null
          payment_id: string | null
          razorpay_refund_id: string | null
          refund_reference: string | null
          reason: string
          requested_by: string
          status: string
          updated_at: string
          user_id: string | null
        }
        Insert: {
          channel?: string
          returned_by?: string | null
          failure_reason?: string | null
          from_app?: boolean
          initiated_at?: string | null
          processing_at?: string | null
          decided_at?: string | null
          decided_by?: string | null
          due_on?: string | null
          invoice_received?: boolean
          payment_reference?: string | null
          processed_at?: string | null
          razorpay_payment_id?: string | null
          retry_of?: string | null
          source?: string
          subscription_id?: string | null
          admin_note?: string | null
          amount: number
          created_at?: string
          id?: string
          order_id: string
          payment_id?: string | null
          razorpay_refund_id?: string | null
          refund_reference?: string | null
          reason: string
          requested_by?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          channel?: string
          returned_by?: string | null
          failure_reason?: string | null
          from_app?: boolean
          initiated_at?: string | null
          processing_at?: string | null
          decided_at?: string | null
          decided_by?: string | null
          due_on?: string | null
          invoice_received?: boolean
          payment_reference?: string | null
          processed_at?: string | null
          razorpay_payment_id?: string | null
          retry_of?: string | null
          source?: string
          subscription_id?: string | null
          admin_note?: string | null
          amount?: number
          created_at?: string
          id?: string
          order_id?: string
          payment_id?: string | null
          razorpay_refund_id?: string | null
          refund_reference?: string | null
          reason?: string
          requested_by?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "refunds_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      scanner_access: {
        Row: {
          expires_at: string
          started_at: string
          user_id: string
          version: string
        }
        Insert: {
          expires_at: string
          started_at?: string
          user_id: string
          version?: string
        }
        Update: {
          expires_at?: string
          started_at?: string
          user_id?: string
          version?: string
        }
        Relationships: []
      }
      scanner_usage: {
        Row: { request_id: string; user_id: string; status: string; created_at: string; completed_at: string | null }
        Insert: { request_id: string; user_id: string; status?: string; created_at?: string; completed_at?: string | null }
        Update: { request_id?: string; user_id?: string; status?: string; created_at?: string; completed_at?: string | null }
        Relationships: []
      }
      support_requests: {
        Row: {
          status: string
          reply: string | null
          replied_at: string | null
          replied_by: string | null
          canteen_id: string | null
          category: string
          created_at: string
          description: string
          email_sent_at: string | null
          seen_at: string | null
          email_status: string
          id: string
          order_number: string
          rating: number | null
          sender_email: string
          sender_name: string
          sender_role: string
          submission_id: string
          user_id: string
        }
        Insert: {
          status?: string
          reply?: string | null
          replied_at?: string | null
          replied_by?: string | null
          canteen_id?: string | null
          category: string
          created_at?: string
          description: string
          email_sent_at?: string | null
          seen_at?: string | null
          email_status?: string
          id?: string
          order_number?: string
          rating?: number | null
          sender_email?: string
          sender_name: string
          sender_role: string
          submission_id: string
          user_id: string
        }
        Update: {
          status?: string
          reply?: string | null
          replied_at?: string | null
          replied_by?: string | null
          canteen_id?: string | null
          category?: string
          created_at?: string
          description?: string
          email_sent_at?: string | null
          seen_at?: string | null
          email_status?: string
          id?: string
          order_number?: string
          rating?: number | null
          sender_email?: string
          sender_name?: string
          sender_role?: string
          submission_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_requests_canteen_id_fkey"
            columns: ["canteen_id"]
            isOneToOne: false
            referencedRelation: "canteens"
            referencedColumns: ["id"]
          },
        ]
      }
      user_language_preferences: {
        Row: {
          language: string
          updated_at: string
          user_id: string
        }
        Insert: {
          language?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          language?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      faculty_events: {
          Row: { id: string; category: string; event_time: string | null; faculty_budget: number | null; custom_food_request: string; organizer: string; completed_at: string | null; faculty_user_id: string; canteen_id: string; name: string; event_code: string | null; serial_number: number; token_prefix: string; description: string; event_date: string | null; venue: string; faculty_note: string; estimated_budget: number; served_food_quantities: Json; served_food_updated_at: string | null; event_logo_path: string | null; archived_at: string | null; food_requirements: Json; food_request_message: string; food_confirmation: Json; canteen_note: string; initial_capacity: number; approved_capacity: number; next_token_sequence: number; status: string; created_at: string; updated_at: string }
          Insert: { id?: string; category?: string; event_time?: string | null; faculty_budget?: number | null; custom_food_request?: string; organizer?: string; completed_at?: string | null; faculty_user_id: string; canteen_id: string; name: string; event_code?: string | null; serial_number?: number; token_prefix: string; description?: string; event_date?: string | null; venue?: string; faculty_note?: string; estimated_budget?: number; served_food_quantities?: Json; served_food_updated_at?: string | null; event_logo_path?: string | null; archived_at?: string | null; food_requirements?: Json; food_request_message?: string; food_confirmation?: Json; canteen_note?: string; initial_capacity: number; approved_capacity: number; next_token_sequence?: number; status?: string; created_at?: string; updated_at?: string }
          Update: { id?: string; category?: string; event_time?: string | null; faculty_budget?: number | null; custom_food_request?: string; organizer?: string; completed_at?: string | null; faculty_user_id?: string; canteen_id?: string; name?: string; event_code?: string | null; serial_number?: number; token_prefix?: string; description?: string; event_date?: string | null; venue?: string; faculty_note?: string; estimated_budget?: number; served_food_quantities?: Json; served_food_updated_at?: string | null; event_logo_path?: string | null; archived_at?: string | null; food_requirements?: Json; food_request_message?: string; food_confirmation?: Json; canteen_note?: string; initial_capacity?: number; approved_capacity?: number; next_token_sequence?: number; status?: string; created_at?: string; updated_at?: string }
        Relationships: []
      }
      faculty_event_capacity_requests: {
        Row: { id: string; event_id: string; faculty_user_id: string; additional_tokens: number; proposed_capacity: number; revised_food_quantities: Json; confirmed_food_quantities: Json; confirmed_food_prices: Json; status: string; canteen_note: string; responded_by: string | null; created_at: string; responded_at: string | null }
        Insert: { id?: string; event_id: string; faculty_user_id: string; additional_tokens: number; proposed_capacity: number; revised_food_quantities?: Json; confirmed_food_quantities?: Json; confirmed_food_prices?: Json; status?: string; canteen_note?: string; responded_by?: string | null; created_at?: string; responded_at?: string | null }
        Update: { id?: string; event_id?: string; faculty_user_id?: string; additional_tokens?: number; proposed_capacity?: number; revised_food_quantities?: Json; confirmed_food_quantities?: Json; confirmed_food_prices?: Json; status?: string; canteen_note?: string; responded_by?: string | null; created_at?: string; responded_at?: string | null }
        Relationships: []
      }
      faculty_event_signals: {
        Row: { canteen_id: string; changed_at: string }
        Insert: { canteen_id: string; changed_at?: string }
        Update: { canteen_id?: string; changed_at?: string }
        Relationships: []
      }
      faculty_event_tokens: {
          Row: { id: string; distributed: boolean; event_id: string; sequence_number: number; token_number: string; customer_id: string; canteen_id: string; order_id: string | null; status: string; created_at: string; collected_at: string | null; cancelled_at: string | null }
          Insert: { id?: string; distributed?: boolean; event_id: string; sequence_number: number; token_number: string; customer_id: string; canteen_id: string; order_id?: string | null; status?: string; created_at?: string; collected_at?: string | null; cancelled_at?: string | null }
          Update: { id?: string; distributed?: boolean; event_id?: string; sequence_number?: number; token_number?: string; customer_id?: string; canteen_id?: string; order_id?: string | null; status?: string; created_at?: string; collected_at?: string | null; cancelled_at?: string | null }
        Relationships: []
      }
      faculty_event_token_requests: {
        Row: { id: string; event_id: string; requester_user_id: string; requested_count: number; status: string; canteen_note: string; responded_by: string | null; created_at: string; responded_at: string | null }
        Insert: { id?: string; event_id: string; requester_user_id: string; requested_count: number; status?: string; canteen_note?: string; responded_by?: string | null; created_at?: string; responded_at?: string | null }
        Update: { id?: string; event_id?: string; requester_user_id?: string; requested_count?: number; status?: string; canteen_note?: string; responded_by?: string | null; created_at?: string; responded_at?: string | null }
        Relationships: []
      }
      faculty_event_audit: {
        Row: { id: number; event_id: string; actor_id: string | null; action: string; details: Json; created_at: string }
        Insert: { id?: number; event_id: string; actor_id?: string | null; action: string; details?: Json; created_at?: string }
        Update: { id?: number; event_id?: string; actor_id?: string | null; action?: string; details?: Json; created_at?: string }
        Relationships: []
      }
      offline_pos_transactions: {
        Row: { transaction_id: string; canteen_id: string; owner_user_id: string; client_created_at: string; lines: Json; subtotal: number; total: number; payment_method: string; payment_status: string; created_at: string }
        Insert: { transaction_id: string; canteen_id: string; owner_user_id: string; client_created_at: string; lines: Json; subtotal: number; total: number; payment_method: string; payment_status: string; created_at?: string }
        Update: { transaction_id?: string; canteen_id?: string; owner_user_id?: string; client_created_at?: string; lines?: Json; subtotal?: number; total?: number; payment_method?: string; payment_status?: string; created_at?: string }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      hungry_claim_map_slot: {
        Args: { p_service: string }
        Returns: boolean
      }
      hungry_request_canteen_location: {
        Args: { p_address: string; p_latitude: number; p_longitude: number; p_owner: string }
        Returns: string
      }
      hungry_review_canteen_location: {
        Args: { p_admin: string; p_approve: boolean; p_note?: string; p_request: string }
        Returns: undefined
      }
      current_canteen: { Args: never; Returns: string }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      hungry_allow_canteen_owner_login: {
        Args: { p_ip_key: string; p_owner_key: string }
        Returns: boolean
      }
      hungry_expire_stale_orders: {
        Args: { p_minutes?: number }
        Returns: number
      }
      hungry_distribute_faculty_event_tokens: { Args: { p_event_id: string; p_organizer_user_id: string; p_count: number }; Returns: number }
      hungry_cancel_faculty_event_token: { Args: { p_token_id: string; p_organizer_user_id: string }; Returns: string }
      hungry_claim_unpaid_orders: { Args: { p_limit?: number }; Returns: Json }
      hungry_mark_order_uncollected: { Args: { p_order: string; p_owner: string }; Returns: boolean }
      hungry_cancel_unpaid_order: { Args: { p_order: string; p_expired?: boolean }; Returns: boolean }
      hungry_restore_paid_order: { Args: { p_order: string }; Returns: string }
      hungry_mark_order_paid: { Args: { p_order: string }; Returns: string }
      hungry_confirm_order_bill_print: { Args: { p_order_id: string; p_owner_user_id: string; p_paper_width: string }; Returns: { confirmed_at: string; already_confirmed: boolean }[] }
      hungry_acknowledge_bill_print_thank_you: { Args: { p_order_id: string; p_customer_user_id: string }; Returns: boolean }
      hungry_acknowledge_collected_order_thank_you: { Args: { p_order_id: string; p_customer_user_id: string }; Returns: boolean }
      hungry_confirm_printed_order_food_received: { Args: { p_order_id: string; p_customer_user_id: string }; Returns: { confirmed_at: string; already_confirmed: boolean }[] }
      hungry_resolve_faculty_event_capacity_request: { Args: { p_request_id: string; p_canteen_owner_id: string; p_approve: boolean; p_confirmed_food_quantities?: Json; p_confirmed_food_prices?: Json; p_note?: string }; Returns: string }
      hungry_review_faculty_event_request: { Args: { p_event_id: string; p_canteen_owner_id: string; p_accept: boolean; p_note?: string }; Returns: string }
      hungry_publish_faculty_event: { Args: { p_event_id: string; p_canteen_owner_id: string; p_confirmed_food_quantities: Json; p_confirmed_food_prices: Json; p_note?: string }; Returns: string }
      hungry_place_event_order: {
        Args: { p_event_id: string; p_event_code: string; p_user: string; p_canteen: string; p_customer_name: string; p_lines: Json; p_order_type: string; p_payment_method: string; p_expected_subtotal: number; p_coupon_id: string; p_discount: number; p_idempotency_key: string; p_order_number: string; p_pickup_code: string }
        Returns: { order_id: string; already_existed: boolean; token_number: string }[]
      }
      hungry_get_event_capacity: { Args: { p_event_id: string }; Returns: { approved_capacity: number; issued_tokens: number; tokens_remaining: number; collected_tokens: number; cancelled_tokens: number }[] }
      hungry_request_faculty_event_tokens: { Args: { p_event_id: string; p_requester_user_id: string; p_requested_count: number }; Returns: Json }
      hungry_resolve_faculty_event_token_request: { Args: { p_request_id: string; p_canteen_owner_id: string; p_approve: boolean; p_note?: string }; Returns: Json }
        hungry_submit_faculty_event_quotation: { Args: { p_event_id: string; p_canteen_owner_id: string; p_quantities: Json; p_prices: Json; p_note?: string }; Returns: number }
        hungry_review_faculty_event_quotation: { Args: { p_event_id: string; p_faculty_user_id: string; p_approve: boolean; p_note?: string }; Returns: string }
        hungry_issue_faculty_event_token: { Args: { p_event_id: string; p_event_code: string; p_customer_user_id: string; p_canteen_id: string }; Returns: { token_number: string; approved_capacity: number; issued_tokens: number; tokens_remaining: number; already_issued: boolean }[] }
        hungry_complete_faculty_event: { Args: { p_event_id: string; p_canteen_owner_id: string }; Returns: string }
        hungry_collect_faculty_event_token: { Args: { p_token_id: string; p_canteen_owner_id: string }; Returns: string }
        hungry_update_faculty_event_served_quantities: { Args: { p_event_id: string; p_canteen_owner_id: string; p_quantities: Json }; Returns: Json }
      hungry_checkout_order: {
        Args: { p_user: string; p_canteen: string; p_customer_name: string; p_lines: Json; p_order_type: string; p_payment_method: string; p_expected_subtotal: number; p_coupon_id: string | null; p_discount: number; p_idempotency_key: string; p_order_number: string; p_pickup_code: string; p_expected_parcel_charge: number }
        Returns: { order_id: string; already_existed: boolean }[]
      }
      hungry_confirm_counter_payment: { Args: { p_order: string; p_owner: string; p_pickup_code: string }; Returns: string }
      hungry_cancel_counter_order: { Args: { p_order: string; p_reason: string }; Returns: boolean }
      hungry_cancel_overdue_counter_orders: { Args: Record<string, never>; Returns: number }
      hungry_finish_counter_refund: { Args: { p_order: string; p_actor: string }; Returns: Json }
      hungry_place_order: {
        Args: {
          p_canteen: string
          p_coupon_id: string
          p_customer_name: string
          p_discount: number
          p_expected_subtotal: number
          p_idempotency_key: string
          p_lines: Json
          p_order_number: string
          p_order_type: string
          p_payment_method: string
          p_pickup_code: string
          p_user: string
        }
        Returns: {
          already_existed: boolean
          order_id: string
        }[]
      }
      hungry_release_order: {
        Args: { p_order: string; p_payment_status?: string }
        Returns: boolean
      }
      hungry_start_scanner_trial: {
        Args: never
        Returns: {
          expires_at: string
          started_at: string
          user_id: string
          version: string
        }
        SetofOptions: {
          from: "*"
          to: "scanner_access"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      hungry_get_scanner_usage: { Args: never; Returns: { completed_orders: number; total_usages: number; used_usages: number; remaining_usages: number }[] }
      hungry_reserve_scanner_usage: { Args: { p_request_id: string }; Returns: { reserved: boolean; completed_orders: number; total_usages: number; used_usages: number; remaining_usages: number }[] }
      hungry_complete_scanner_usage: { Args: { p_request_id: string }; Returns: { completed_orders: number; total_usages: number; used_usages: number; remaining_usages: number }[] }
      hungry_release_scanner_usage: { Args: { p_request_id: string; p_user_id: string }; Returns: boolean }
      owns_canteen: { Args: { _canteen: string }; Returns: boolean }
      valid_canteen_hours: { Args: { p_hours: Json }; Returns: boolean }
    }
    Enums: {
      app_role: "admin"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin"],
    },
  },
} as const
