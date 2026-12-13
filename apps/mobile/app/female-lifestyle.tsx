import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  TextInput,
  Modal,
  Alert,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { BioPulseColors } from '../constants/Colors';
import { BioPulseBackground } from '../components/common/BioPulseBackground';
import { BioPulseButton } from '../components/common/BioPulseButton';
import { FemaleOnboardingHeader } from '../components/onboarding/FemaleOnboardingHeader';
import { useFemaleOnboarding, FemaleLifestyleState } from '../features/onboarding';

/**
 * SCREEN 9: FEMALE LIFESTYLE (Step 4 of 5)
 *
 * Matches Screenshot 9:
 * - Header: Step 4 of 5 with 4 segments filled
 * - Title: "Lifestyle" with running wellness icon
 * - Fast food / processed food frequency (Rarely | 1–2 times | 3+ times)
 * - Exercise frequency (None | 1–2 times | 3+ times)
 * - Sleep (average per night): < 6 hrs | 6–8 hrs | > 8 hrs
 * - Stress level: Low | Moderate | High
 * - Compact dropdown-style row for Water (1.6 L), Smoking (No), Alcohol (Rarely)
 * - Additional notes (optional) with 0/200 limit
 * - Primary "Continue →" pink CTA
 */
export default function FemaleLifestyleScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { lifestyle, updateLifestyle } = useFemaleOnboarding();

  // Local state initialized with context/persisted values
  const [fastFood, setFastFood] = useState<FemaleLifestyleState['fastFoodIntake']>(
    lifestyle.fastFoodIntake || ''
  );
  const [exercise, setExercise] = useState<FemaleLifestyleState['exerciseFrequency']>(
    lifestyle.exerciseFrequency || ''
  );
  const [sleep, setSleep] = useState<number>(lifestyle.sleepHours || 0);
  const [stress, setStress] = useState<FemaleLifestyleState['stressLevel']>(
    lifestyle.stressLevel || ''
  );
  const [water, setWater] = useState<string>(lifestyle.waterIntake || '');
  const [smoking, setSmoking] = useState<string>(lifestyle.smokingStatus || '');
  const [alcohol, setAlcohol] = useState<string>(lifestyle.alcoholIntake || '');
  const [notes, setNotes] = useState<string>(lifestyle.additionalNotes || '');

  // Interactive picker modal state
  const WATER_OPTIONS = ['1.0 L', '1.5 L', '1.6 L', '2.0 L', '2.5 L', '3.0 L+'];
  const SMOKING_OPTIONS = ['No', 'Occasionally', 'Regularly'];
  const ALCOHOL_OPTIONS = ['None', 'Rarely', '1–2 / week', '3+ / week'];

  const [activePicker, setActivePicker] = useState<'water' | 'smoking' | 'alcohol' | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const bottomPad = Math.max(insets.bottom, 20);

  const handleContinue = useCallback(() => {
    setValidationError(null);
    if (!fastFood || !exercise || !sleep || !stress) {
      const msg = 'Please select your fast food, exercise, sleep, and stress responses before continuing.';
      setValidationError(msg);
      Alert.alert('Complete lifestyle information', msg);
      return;
    }
    updateLifestyle({
      fastFoodIntake: fastFood,
      exerciseFrequency: exercise,
      sleepHours: sleep,
      stressLevel: stress,
      waterIntake: water,
      smokingStatus: smoking,
      alcoholIntake: alcohol,
      additionalNotes: notes,
    });
    router.push('/female-review');
  }, [fastFood, exercise, sleep, stress, water, smoking, alcohol, notes, updateLifestyle, router]);

  return (
    <BioPulseBackground style={styles.container}>
      <StatusBar style="dark" backgroundColor="transparent" translucent />

      {/* Top Navigation Bar with Step 4 of 5 */}
      <FemaleOnboardingHeader
        step={4}
        totalSteps={5}
        onBack={() => router.back()}
        accentColor="#F43F7D"
      />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPad + 24 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.mainWrapper, { maxWidth: Math.min(width, 460) }]}>
          {/* Header Title with Running Icon */}
          <View style={styles.headerTitleRow}>
            <View style={styles.headerIconBox}>
              <Ionicons name="walk" size={24} color="#0284C7" />
            </View>
            <View style={styles.headerTitleTextCol}>
              <Text style={styles.screenTitle}>Lifestyle</Text>
              <Text style={styles.screenSubtitle}>
                Your daily habits can impact PCOS symptoms. Share a few details to get a clearer picture.
              </Text>
            </View>
          </View>

          {/* 1. Fast food / processed food */}
          <View style={styles.sectionBox}>
            <View style={styles.labelRow}>
              <Ionicons name="fast-food-outline" size={17} color={BioPulseColors.textPrimary} style={{ marginRight: 6 }} />
              <Text style={styles.sectionLabel}>Fast food / processed food</Text>
              <Ionicons name="information-circle-outline" size={15} color={BioPulseColors.textSecondary} style={{ marginLeft: 4 }} />
            </View>

            <View style={styles.pillRow}>
              {[
                { key: 'never', label: 'Rarely' },
                { key: 'occasionally', label: '1–2 times\nper week' },
                { key: 'frequently', label: '3+ times\nper week' },
              ].map((item) => {
                const isSelected = fastFood === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => setFastFood(item.key as FemaleLifestyleState['fastFoodIntake'])}
                    style={[styles.optionPill, isSelected && styles.optionPillSelected]}
                  >
                    <Text style={[styles.optionPillText, isSelected && styles.optionPillTextSelected]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* 2. Exercise frequency */}
          <View style={styles.sectionBox}>
            <View style={styles.labelRow}>
              <Ionicons name="barbell-outline" size={17} color={BioPulseColors.textPrimary} style={{ marginRight: 6 }} />
              <Text style={styles.sectionLabel}>Exercise frequency</Text>
              <Ionicons name="information-circle-outline" size={15} color={BioPulseColors.textSecondary} style={{ marginLeft: 4 }} />
            </View>

            <View style={styles.pillRow}>
              {[
                { key: 'none', label: 'None' },
                { key: '1-2_days', label: '1–2 times\nper week' },
                { key: '3+_days', label: '3+ times\nper week' },
              ].map((item) => {
                const isSelected = exercise === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => setExercise(item.key as FemaleLifestyleState['exerciseFrequency'])}
                    style={[styles.optionPill, isSelected && styles.optionPillSelected]}
                  >
                    <Text style={[styles.optionPillText, isSelected && styles.optionPillTextSelected]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* 3. Sleep (average per night) */}
          <View style={styles.sectionBox}>
            <View style={styles.labelRow}>
              <Ionicons name="moon-outline" size={17} color={BioPulseColors.textPrimary} style={{ marginRight: 6 }} />
              <Text style={styles.sectionLabel}>Sleep (average per night)</Text>
            </View>

            <View style={styles.pillRow}>
              {[
                { val: 5, label: '< 6 hrs' },
                { val: 7, label: '6–8 hrs' },
                { val: 9, label: '> 8 hrs' },
              ].map((item) => {
                const isSelected =
                  (item.val === 5 && sleep > 0 && sleep < 6) ||
                  (item.val === 7 && sleep >= 6 && sleep <= 8) ||
                  (item.val === 9 && sleep > 8);
                return (
                  <Pressable
                    key={item.label}
                    onPress={() => setSleep(item.val)}
                    style={[styles.optionPill, isSelected && styles.optionPillSelected]}
                  >
                    <Text style={[styles.optionPillText, isSelected && styles.optionPillTextSelected]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* 4. Stress level */}
          <View style={styles.sectionBox}>
            <View style={styles.labelRow}>
              <Ionicons name="pulse-outline" size={17} color={BioPulseColors.textPrimary} style={{ marginRight: 6 }} />
              <Text style={styles.sectionLabel}>Stress level</Text>
            </View>

            <View style={styles.pillRow}>
              {(['low', 'moderate', 'high'] as FemaleLifestyleState['stressLevel'][]).map((lvl) => {
                const label = lvl.charAt(0).toUpperCase() + lvl.slice(1);
                const isSelected = stress === lvl;
                return (
                  <Pressable
                    key={lvl}
                    onPress={() => setStress(lvl)}
                    style={[styles.optionPill, isSelected && styles.optionPillSelected]}
                  >
                    <Text style={[styles.optionPillText, isSelected && styles.optionPillTextSelected]}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* 5. Compact Selectors Row (Water, Smoking, Alcohol) */}
          <View style={styles.compactRow}>
            {/* Water */}
            <View style={styles.compactCol}>
              <View style={styles.compactLabelRow}>
                <Ionicons name="water" size={13} color="#0EA5E9" style={{ marginRight: 3 }} />
                <Text style={styles.compactLabel}>Water</Text>
              </View>
              <Pressable
                onPress={() => setActivePicker('water')}
                style={styles.dropdownPill}
                accessibilityRole="button"
                accessibilityLabel="Select daily water intake"
              >
                <Text style={styles.dropdownText}>{water || 'Not provided'}</Text>
                <Ionicons name="chevron-down" size={13} color={BioPulseColors.textMuted} />
              </Pressable>
            </View>

            {/* Smoking */}
            <View style={styles.compactCol}>
              <View style={styles.compactLabelRow}>
                <Ionicons name="ban-outline" size={13} color="#EF4444" style={{ marginRight: 3 }} />
                <Text style={styles.compactLabel}>Smoking</Text>
              </View>
              <Pressable
                onPress={() => setActivePicker('smoking')}
                style={styles.dropdownPill}
                accessibilityRole="button"
                accessibilityLabel="Select smoking status"
              >
                <Text style={styles.dropdownText}>{smoking || 'Not provided'}</Text>
                <Ionicons name="chevron-down" size={13} color={BioPulseColors.textMuted} />
              </Pressable>
            </View>

            {/* Alcohol */}
            <View style={styles.compactCol}>
              <View style={styles.compactLabelRow}>
                <Ionicons name="wine-outline" size={13} color="#8B5CF6" style={{ marginRight: 3 }} />
                <Text style={styles.compactLabel}>Alcohol</Text>
              </View>
              <Pressable
                onPress={() => setActivePicker('alcohol')}
                style={styles.dropdownPill}
                accessibilityRole="button"
                accessibilityLabel="Select alcohol consumption"
              >
                <Text style={styles.dropdownText}>{alcohol || 'Not provided'}</Text>
                <Ionicons name="chevron-down" size={13} color={BioPulseColors.textMuted} />
              </Pressable>
            </View>
          </View>

          {/* 6. Additional notes (optional) */}
          <View style={[styles.sectionBox, { marginTop: 12 }]}>
            <Text style={styles.sectionLabel}>Additional notes (optional)</Text>
            <View style={styles.notesContainer}>
              <TextInput
                style={styles.notesInput}
                placeholder="E.g. diet details, work routine, etc."
                placeholderTextColor={BioPulseColors.textMuted}
                value={notes}
                onChangeText={(t) => setNotes(t.slice(0, 200))}
                multiline
                maxLength={200}
              />
              <Text style={styles.charCount}>{notes.length}/200</Text>
            </View>
          </View>

          {/* Continue CTA */}
          <View style={styles.ctaWrapper}>
            {validationError && (
              <View style={{ backgroundColor: '#FEF2F2', borderColor: '#FECACA', borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 12 }}>
                <Text style={{ color: '#B91C1C', fontSize: 13, fontWeight: '600', textAlign: 'center' }}>{validationError}</Text>
              </View>
            )}
            <BioPulseButton
              title="Continue"
              variant="female"
              showArrow
              onPress={handleContinue}
              style={{ backgroundColor: '#F43F7D', borderColor: '#E11D48' }}
            />
          </View>
        </View>
      </ScrollView>

      {/* Picker Modal for Water, Smoking, Alcohol */}
      <Modal
        visible={activePicker !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setActivePicker(null)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setActivePicker(null)}
        >
          <Pressable style={styles.modalContent} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>
                {activePicker === 'water'
                  ? 'Daily Water Intake'
                  : activePicker === 'smoking'
                  ? 'Smoking Status'
                  : 'Alcohol Consumption'}
              </Text>
              <Pressable
                onPress={() => setActivePicker(null)}
                hitSlop={8}
                style={styles.modalCloseBtn}
              >
                <Ionicons name="close" size={20} color={BioPulseColors.textSecondary} />
              </Pressable>
            </View>

            <View style={styles.modalOptionsList}>
              {(activePicker === 'water'
                ? WATER_OPTIONS
                : activePicker === 'smoking'
                ? SMOKING_OPTIONS
                : ALCOHOL_OPTIONS
              ).map((option) => {
                const isSelected =
                  activePicker === 'water'
                    ? water === option
                    : activePicker === 'smoking'
                    ? smoking === option
                    : alcohol === option;

                return (
                  <Pressable
                    key={option}
                    style={[
                      styles.modalOptionItem,
                      isSelected && styles.modalOptionItemSelected,
                    ]}
                    onPress={() => {
                      if (activePicker === 'water') setWater(option);
                      else if (activePicker === 'smoking') setSmoking(option);
                      else if (activePicker === 'alcohol') setAlcohol(option);
                      setActivePicker(null);
                    }}
                  >
                    <Text
                      style={[
                        styles.modalOptionText,
                        isSelected && styles.modalOptionTextSelected,
                      ]}
                    >
                      {option}
                    </Text>
                    {isSelected && (
                      <Ionicons name="checkmark-circle" size={18} color="#F43F7D" />
                    )}
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </BioPulseBackground>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 8,
  },
  mainWrapper: {
    width: '100%',
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
    marginTop: 4,
  },
  headerIconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#E0F2FE',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  headerTitleTextCol: {
    flex: 1,
  },
  screenTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: BioPulseColors.textPrimary,
    letterSpacing: -0.4,
  },
  screenSubtitle: {
    fontSize: 13,
    color: BioPulseColors.textSecondary,
    marginTop: 2,
    lineHeight: 18,
  },
  sectionBox: {
    marginBottom: 16,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  sectionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: BioPulseColors.textPrimary,
  },
  pillRow: {
    flexDirection: 'row',
    gap: 10,
  },
  optionPill: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: BioPulseColors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  optionPillSelected: {
    backgroundColor: '#F43F7D',
    borderColor: '#F43F7D',
  },
  optionPillText: {
    fontSize: 13,
    fontWeight: '600',
    color: BioPulseColors.textPrimary,
    textAlign: 'center',
    lineHeight: 16,
  },
  optionPillTextSelected: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  compactRow: {
    flexDirection: 'row',
    gap: 10,
    marginVertical: 4,
  },
  compactCol: {
    flex: 1,
  },
  compactLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  compactLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: BioPulseColors.textSecondary,
  },
  dropdownPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 38,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: BioPulseColors.border,
    paddingHorizontal: 10,
  },
  dropdownText: {
    fontSize: 13,
    fontWeight: '600',
    color: BioPulseColors.textPrimary,
  },
  notesContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: BioPulseColors.border,
    padding: 12,
  },
  notesInput: {
    minHeight: 54,
    fontSize: 14,
    color: BioPulseColors.textPrimary,
    textAlignVertical: 'top',
  },
  charCount: {
    alignSelf: 'flex-end',
    fontSize: 11,
    color: BioPulseColors.textMuted,
    marginTop: 4,
  },
  ctaWrapper: {
    marginTop: 8,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContent: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: BioPulseColors.textPrimary,
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalOptionsList: {
    gap: 8,
  },
  modalOptionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  modalOptionItemSelected: {
    backgroundColor: '#FFF1F2',
    borderColor: '#F43F7D',
  },
  modalOptionText: {
    fontSize: 14,
    fontWeight: '500',
    color: BioPulseColors.textPrimary,
  },
  modalOptionTextSelected: {
    fontWeight: '700',
    color: '#E11D48',
  },
});
