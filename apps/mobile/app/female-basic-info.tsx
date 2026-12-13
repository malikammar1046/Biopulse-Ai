import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  TextInput,
  useWindowDimensions,
  Platform,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { BioPulseColors } from '../constants/Colors';
import { BioPulseBackground } from '../components/common/BioPulseBackground';
import { BioPulseButton } from '../components/common/BioPulseButton';
import { DatePickerModal } from '../components/onboarding/DatePickerModal';
import { useFemaleOnboarding } from '../features/onboarding';

/**
 * Calculate age dynamically from ISO 'YYYY-MM-DD'
 */
function calculateAge(dobIso: string): number {
  if (!dobIso) return 0;
  const parts = dobIso.split('-').map(Number);
  if (parts.length !== 3) return 0;

  const today = new Date();
  const birthDate = new Date(parts[0], parts[1] - 1, parts[2]);
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();

  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return Math.max(age, 0);
}

/**
 * Format ISO date string into readable text (e.g. '15 Mar 2002')
 */
function formatReadableDate(dobIso: string): string {
  if (!dobIso) return 'Select date of birth';
  const parts = dobIso.split('-').map(Number);
  if (parts.length !== 3) return dobIso;

  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
}

type PregnancyOption = '' | 'not_pregnant' | 'trying_to_conceive' | 'currently_pregnant';

/**
 * Screen 6: Female Onboarding — Basic Information
 *
 * Implements:
 * - Step 1 of 5 in Female PCOS Screening Pathway
 * - Date of Birth selector with live calculated Age
 * - Height (cm) and Weight (kg) inputs with quick adjust buttons
 * - Live automatic BMI gauge & WHO clinical categorization
 * - Pregnancy status selector
 * - "Continue  →" CTA persisting state into FemaleOnboardingContext
 */
export default function FemaleBasicInfoScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  const { basicInfo, updateBasicInfo } = useFemaleOnboarding();

  // Local interactive state
  const [dob, setDob] = useState<string>(basicInfo.dateOfBirth || '');
  const [heightUnit, setHeightUnit] = useState<'cm' | 'ft'>('cm');
  const [weightUnit, setWeightUnit] = useState<'kg' | 'lbs'>('kg');
  const [heightVal, setHeightVal] = useState<string>(basicInfo.heightCm ? String(basicInfo.heightCm) : '');
  const [weightVal, setWeightVal] = useState<string>(basicInfo.weightKg ? String(basicInfo.weightKg) : '');
  const [pregnancyStatus, setPregnancyStatus] = useState<PregnancyOption>(
    (basicInfo.pregnancyStatus as PregnancyOption) || ''
  );
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSetHeightUnit = useCallback((targetUnit: 'cm' | 'ft') => {
    if (targetUnit === heightUnit) return;
    const num = parseFloat(heightVal);
    if (!isNaN(num) && num > 0) {
      if (targetUnit === 'ft') {
        setHeightVal((num / 30.48).toFixed(1));
      } else {
        setHeightVal(String(Math.round(num * 30.48)));
      }
    }
    setHeightUnit(targetUnit);
  }, [heightVal, heightUnit]);

  const handleSetWeightUnit = useCallback((targetUnit: 'kg' | 'lbs') => {
    if (targetUnit === weightUnit) return;
    const num = parseFloat(weightVal);
    if (!isNaN(num) && num > 0) {
      if (targetUnit === 'lbs') {
        setWeightVal(String(Math.round(num * 2.20462)));
      } else {
        setWeightVal(String(Math.round(num * 0.453592)));
      }
    }
    setWeightUnit(targetUnit);
  }, [weightVal, weightUnit]);

  // Canonical metric values stored in database
  const heightCm = useMemo(() => {
    const raw = parseFloat(heightVal) || 0;
    return heightUnit === 'cm' ? Math.round(raw) : Math.round(raw * 30.48);
  }, [heightVal, heightUnit]);

  const weightKg = useMemo(() => {
    const raw = parseFloat(weightVal) || 0;
    return weightUnit === 'kg' ? Math.round(raw) : Math.round(raw * 0.453592);
  }, [weightVal, weightUnit]);

  const topPad = Math.max(insets.top, Platform.OS === 'android' ? 16 : 12);
  const bottomPad = Math.max(insets.bottom, 20);

  // Derived calculations
  const age = useMemo(() => calculateAge(dob), [dob]);

  const { bmi, bmiCategory, bmiColor, bmiBg } = useMemo(() => {
    const heightM = heightCm / 100;
    const computedBmi =
      heightM > 0 ? parseFloat((weightKg / (heightM * heightM)).toFixed(1)) : 0;

    let category = 'Normal weight';
    let color: string = BioPulseColors.teal;
    let bg = '#E6F8F9';

    if (!heightCm || !weightKg) { category = 'Enter measurements'; } else if (computedBmi < 18.5) {
      category = 'Underweight';
      color = '#3B82F6';
      bg = '#EFF6FF';
    } else if (computedBmi < 25.0) {
      category = 'Normal weight';
      color = '#10B981';
      bg = '#ECFDF5';
    } else if (computedBmi < 30.0) {
      category = 'Overweight';
      color = '#F59E0B';
      bg = '#FFFBEB';
    } else {
      category = 'Elevated (Obese)';
      color = '#EF4444';
      bg = '#FEF2F2';
    }

    return { bmi: computedBmi, bmiCategory: category, bmiColor: color, bmiBg: bg };
  }, [heightCm, weightKg]);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/pathway-selection');
    }
  }, [router]);

  const handleContinue = useCallback(() => {
    setValidationError(null);
    if (!dob || age < 12 || age > 65) {
      const msg = 'Please select a valid date of birth (age 12 to 65 years).';
      setValidationError(msg);
      Alert.alert('Invalid Date of Birth', msg);
      return;
    }
    if (heightCm < 100 || heightCm > 240) {
      const msg = 'Please enter a valid height between 100 cm and 240 cm.';
      setValidationError(msg);
      Alert.alert('Invalid Height', msg);
      return;
    }
    if (weightKg < 30 || weightKg > 250) {
      const msg = 'Please enter a valid weight between 30 kg and 250 kg.';
      setValidationError(msg);
      Alert.alert('Invalid Weight', msg);
      return;
    }

    if (!pregnancyStatus) {
      const msg = 'Please select your pregnancy status before continuing.';
      setValidationError(msg);
      Alert.alert('Pregnancy status', msg);
      return;
    }

    // Persist basic information
    updateBasicInfo({
      dateOfBirth: dob,
      age,
      heightCm,
      weightKg,
      bmi,
      pregnancyStatus,
    });

    // Advance to Step 2: Cycle Health
    router.push('/female-cycle-health');
  }, [dob, age, heightCm, weightKg, bmi, pregnancyStatus, updateBasicInfo, router]);

  return (
    <BioPulseBackground style={styles.container}>
      <StatusBar style="dark" backgroundColor="transparent" translucent />

      {/* Top Navigation Bar with Step Indicator */}
      <View style={[styles.topBar, { paddingTop: topPad }]}>
        <Pressable onPress={handleBack} style={styles.backButton} hitSlop={12}>
          <Ionicons name="arrow-back" size={24} color={BioPulseColors.textPrimary} />
        </Pressable>

        <View style={styles.stepIndicatorContainer}>
          <Text style={styles.stepIndicatorText}>Step 1 of 5</Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: '20%' }]} />
          </View>
        </View>

        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: bottomPad + 16 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.mainWrapper, { maxWidth: Math.min(width, 460) }]}>
          {/* Header Title */}
          <View style={styles.titleSection}>
            <Text style={styles.screenTitle}>Basic Information</Text>
            <Text style={styles.screenSubtitle}>
              These metrics establish your baseline for personalized PCOS screening.
            </Text>
          </View>

          {/* 1. Date of Birth & Age Card */}
          <View style={styles.card}>
            <Text style={styles.cardHeaderTitle}>Date of Birth & Age</Text>
            <Pressable
              onPress={() => setIsDatePickerOpen(true)}
              style={styles.dobSelector}
              accessibilityRole="button"
              accessibilityLabel="Select Date of Birth"
            >
              <View style={styles.dobLeft}>
                <Ionicons
                  name="calendar-outline"
                  size={20}
                  color={BioPulseColors.teal}
                  style={{ marginRight: 10 }}
                />
                <Text style={styles.dobDateText}>{formatReadableDate(dob)}</Text>
              </View>

              <View style={styles.ageBadge}>
                <Text style={styles.ageBadgeText}>{age} yrs</Text>
              </View>
            </Pressable>
          </View>

          {/* 2. Height & Weight Measurements Card */}
          <View style={styles.card}>
            <Text style={styles.cardHeaderTitle}>Measurements</Text>

            {/* Height Row */}
            <View style={styles.metricRow}>
              <View style={styles.metricLeft}>
                <Text style={styles.metricLabel}>Height</Text>
                <View style={styles.metricInputWrapper}>
                  <TextInput
                    style={styles.metricTextInput}
                    accessibilityLabel="Female height input"
                    value={heightVal}
                    onChangeText={setHeightVal}
                    keyboardType="numeric"
                    maxLength={5}
                  />
                  <Text style={styles.metricUnit}>{heightUnit}</Text>
                </View>
              </View>

              <View style={styles.adjustSection}>
                <View style={styles.unitToggleGroup}>
                  <Pressable
                    onPress={() => handleSetHeightUnit('cm')}
                    style={[styles.unitToggleBtn, heightUnit === 'cm' && styles.unitToggleBtnActive]}
                  >
                    <Text style={[styles.unitToggleText, heightUnit === 'cm' && styles.unitToggleTextActive]}>
                      cm
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => handleSetHeightUnit('ft')}
                    style={[styles.unitToggleBtn, heightUnit === 'ft' && styles.unitToggleBtnActive]}
                  >
                    <Text style={[styles.unitToggleText, heightUnit === 'ft' && styles.unitToggleTextActive]}>
                      ft
                    </Text>
                  </Pressable>
                </View>

                <View style={styles.adjustButtonsRow}>
                  <Pressable
                    onPress={() => {
                      const cur = parseFloat(heightVal) || 0;
                      const delta = heightUnit === 'cm' ? 1 : 0.1;
                      const next = Math.max(heightUnit === 'cm' ? 80 : 2.5, cur - delta);
                      setHeightVal(heightUnit === 'cm' ? String(Math.round(next)) : next.toFixed(1));
                    }}
                    style={styles.adjustBtn}
                    hitSlop={8}
                  >
                    <Ionicons name="remove" size={18} color={BioPulseColors.textPrimary} />
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      const cur = parseFloat(heightVal) || 0;
                      const delta = heightUnit === 'cm' ? 1 : 0.1;
                      const next = Math.min(heightUnit === 'cm' ? 250 : 8.2, cur + delta);
                      setHeightVal(heightUnit === 'cm' ? String(Math.round(next)) : next.toFixed(1));
                    }}
                    style={styles.adjustBtn}
                    hitSlop={8}
                  >
                    <Ionicons name="add" size={18} color={BioPulseColors.textPrimary} />
                  </Pressable>
                </View>
              </View>
            </View>

            <View style={styles.divider} />

            {/* Weight Row */}
            <View style={styles.metricRow}>
              <View style={styles.metricLeft}>
                <Text style={styles.metricLabel}>Weight</Text>
                <View style={styles.metricInputWrapper}>
                  <TextInput
                    style={styles.metricTextInput}
                    accessibilityLabel="Female weight input"
                    value={weightVal}
                    onChangeText={setWeightVal}
                    keyboardType="numeric"
                    maxLength={5}
                  />
                  <Text style={styles.metricUnit}>{weightUnit}</Text>
                </View>
              </View>

              <View style={styles.adjustSection}>
                <View style={styles.unitToggleGroup}>
                  <Pressable
                    onPress={() => handleSetWeightUnit('kg')}
                    style={[styles.unitToggleBtn, weightUnit === 'kg' && styles.unitToggleBtnActive]}
                  >
                    <Text style={[styles.unitToggleText, weightUnit === 'kg' && styles.unitToggleTextActive]}>
                      kg
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => handleSetWeightUnit('lbs')}
                    style={[styles.unitToggleBtn, weightUnit === 'lbs' && styles.unitToggleBtnActive]}
                  >
                    <Text style={[styles.unitToggleText, weightUnit === 'lbs' && styles.unitToggleTextActive]}>
                      lbs
                    </Text>
                  </Pressable>
                </View>

                <View style={styles.adjustButtonsRow}>
                  <Pressable
                    onPress={() => {
                      const cur = parseFloat(weightVal) || 0;
                      const next = Math.max(weightUnit === 'kg' ? 25 : 55, cur - 1);
                      setWeightVal(String(Math.round(next)));
                    }}
                    style={styles.adjustBtn}
                    hitSlop={8}
                  >
                    <Ionicons name="remove" size={18} color={BioPulseColors.textPrimary} />
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      const cur = parseFloat(weightVal) || 0;
                      const next = Math.min(weightUnit === 'kg' ? 300 : 660, cur + 1);
                      setWeightVal(String(Math.round(next)));
                    }}
                    style={styles.adjustBtn}
                    hitSlop={8}
                  >
                    <Ionicons name="add" size={18} color={BioPulseColors.textPrimary} />
                  </Pressable>
                </View>
              </View>
            </View>
          </View>

          {/* 3. Automatic BMI Calculation Card */}
          <View style={[styles.card, styles.bmiCard]}>
            <View style={styles.bmiHeaderRow}>
              <View>
                <Text style={styles.bmiTitle}>Body Mass Index (BMI)</Text>
                <Text style={styles.bmiSubtext}>WHO Clinical Classification</Text>
              </View>
              <View style={[styles.bmiCategoryBadge, { backgroundColor: bmiBg }]}>
                <Text style={[styles.bmiCategoryText, { color: bmiColor }]}>
                  {bmiCategory}
                </Text>
              </View>
            </View>

            <View style={styles.bmiScoreRow}>
              <Text style={styles.bmiScore}>{bmi}</Text>
              <Text style={styles.bmiScoreUnit}>kg/m²</Text>
            </View>
          </View>

          {/* 4. Pregnancy Status Card */}
          <View style={styles.card}>
            <Text style={styles.cardHeaderTitle}>Pregnancy Status</Text>
            <Text style={styles.cardSubtitle}>
              Helps refine hormonal assessment parameters.
            </Text>

            <View style={styles.pregnancyOptionsContainer}>
              {[
                { key: 'not_pregnant', label: 'Not pregnant' },
                { key: 'trying_to_conceive', label: 'Trying to conceive' },
                { key: 'currently_pregnant', label: 'Currently pregnant' },
              ].map((opt) => {
                const isSelected = pregnancyStatus === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => setPregnancyStatus(opt.key as PregnancyOption)}
                    style={[
                      styles.pregnancyOption,
                      isSelected && styles.pregnancyOptionSelected,
                    ]}
                  >
                    <View
                      style={[
                        styles.radioCircle,
                        isSelected && styles.radioCircleSelected,
                      ]}
                    >
                      {isSelected && <View style={styles.radioInnerDot} />}
                    </View>
                    <Text
                      style={[
                        styles.pregnancyOptionText,
                        isSelected && styles.pregnancyOptionTextSelected,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* 5. Continue CTA */}
          <View style={styles.ctaContainer}>
            {validationError && (
              <View style={{ backgroundColor: '#FEF2F2', borderColor: '#FECACA', borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 12 }}>
                <Text style={{ color: '#B91C1C', fontSize: 13, fontWeight: '600', textAlign: 'center' }}>{validationError}</Text>
              </View>
            )}
            <BioPulseButton
              title="Continue"
              variant="primary"
              showArrow
              onPress={handleContinue}
            />
          </View>
        </View>
      </ScrollView>

      {/* Date Picker Modal */}
      <DatePickerModal
        visible={isDatePickerOpen}
        initialDateIso={dob}
        onConfirm={(newIsoDate) => {
          setDob(newIsoDate);
          setIsDatePickerOpen(false);
        }}
        onClose={() => setIsDatePickerOpen(false)}
      />
    </BioPulseBackground>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: BioPulseColors.border,
  },
  stepIndicatorContainer: {
    alignItems: 'center',
  },
  stepIndicatorText: {
    fontSize: 12,
    fontWeight: '700',
    color: BioPulseColors.teal,
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  progressTrack: {
    width: 100,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(22, 184, 196, 0.2)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: BioPulseColors.teal,
    borderRadius: 2,
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    paddingHorizontal: 18,
  },
  mainWrapper: {
    width: '100%',
  },
  titleSection: {
    marginVertical: 14,
  },
  screenTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: BioPulseColors.textPrimary,
    letterSpacing: -0.4,
  },
  screenSubtitle: {
    fontSize: 13.5,
    color: BioPulseColors.textSecondary,
    marginTop: 4,
    lineHeight: 20,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1.2,
    borderColor: BioPulseColors.border,
    marginBottom: 14,
    shadowColor: '#16B8C4',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeaderTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: BioPulseColors.textPrimary,
    marginBottom: 4,
  },
  cardSubtitle: {
    fontSize: 12.5,
    color: BioPulseColors.textSecondary,
    marginBottom: 12,
  },
  dobSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F5FBFC',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: BioPulseColors.border,
    marginTop: 8,
  },
  dobLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dobDateText: {
    fontSize: 15,
    fontWeight: '600',
    color: BioPulseColors.textPrimary,
  },
  ageBadge: {
    backgroundColor: BioPulseColors.teal,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  ageBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  metricLabel: {
    fontSize: 13,
    color: BioPulseColors.textSecondary,
    fontWeight: '500',
  },
  metricValue: {
    fontSize: 22,
    fontWeight: '800',
    color: BioPulseColors.textPrimary,
    marginTop: 2,
  },
  metricUnit: {
    fontSize: 14,
    fontWeight: '600',
    color: BioPulseColors.textSecondary,
  },
  metricLeft: {
    flex: 1,
  },
  metricInputWrapper: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: 2,
  },
  metricTextInput: {
    fontSize: 24,
    fontWeight: '800',
    color: BioPulseColors.textPrimary,
    minWidth: 46,
    padding: 0,
    marginRight: 4,
  },
  adjustSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  unitToggleGroup: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    padding: 2,
  },
  unitToggleBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    minWidth: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unitToggleBtnActive: {
    backgroundColor: '#F43F7D',
  },
  unitToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: BioPulseColors.textSecondary,
  },
  unitToggleTextActive: {
    color: '#FFFFFF',
  },
  adjustButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  adjustBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#F0F9FB',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: BioPulseColors.border,
  },
  divider: {
    height: 1,
    backgroundColor: BioPulseColors.borderSubtle,
    marginVertical: 10,
  },
  bmiCard: {
    backgroundColor: '#FFFFFF',
    borderColor: 'rgba(22, 184, 196, 0.35)',
  },
  bmiHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  bmiTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: BioPulseColors.textPrimary,
  },
  bmiSubtext: {
    fontSize: 12,
    color: BioPulseColors.textSecondary,
    marginTop: 2,
  },
  bmiCategoryBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  bmiCategoryText: {
    fontSize: 12,
    fontWeight: '700',
  },
  bmiScoreRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: 8,
  },
  bmiScore: {
    fontSize: 28,
    fontWeight: '800',
    color: BioPulseColors.textPrimary,
  },
  bmiScoreUnit: {
    fontSize: 14,
    color: BioPulseColors.textSecondary,
    fontWeight: '600',
    marginLeft: 6,
  },
  pregnancyOptionsContainer: {
    gap: 8,
    marginTop: 4,
  },
  pregnancyOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: BioPulseColors.border,
    backgroundColor: '#F8FCFD',
  },
  pregnancyOptionSelected: {
    borderColor: BioPulseColors.teal,
    backgroundColor: '#EBF8FA',
  },
  radioCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: BioPulseColors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  radioCircleSelected: {
    borderColor: BioPulseColors.teal,
  },
  radioInnerDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: BioPulseColors.teal,
  },
  pregnancyOptionText: {
    fontSize: 14,
    color: BioPulseColors.textSecondary,
    fontWeight: '500',
  },
  pregnancyOptionTextSelected: {
    color: BioPulseColors.textPrimary,
    fontWeight: '700',
  },
  ctaContainer: {
    marginTop: 8,
    marginBottom: 16,
  },
});
