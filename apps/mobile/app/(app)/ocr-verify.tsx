import { submitVerifiedLabWorkflow, LabCheckpoint } from '../../services/labWorkflowService';
import React, { useState, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  Alert,
  ActivityIndicator,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { BioPulseColors } from '../../constants/Colors';
import { BioPulseBackground } from '../../components/common/BioPulseBackground';
import { BioPulseButton } from '../../components/common/BioPulseButton';
import { useAuth } from '../../features/authentication';
import { useHealthStore, ClinicalLabRow } from '../../store';
import {
  evaluateResultStatus,
  mapDbStatusToUiLabel,
  parseNumericValue,
  DatabaseResultStatus,
  generateClientUuid,
} from '../../services/reportService';
import { categorizeTestName, LabCategory } from '../../services/ocrService';
import {
  mapVerifiedLabsToTier2Inputs,
  submitTier2AssessmentWithStatus,
  resolveAssessmentPathway,
} from '../../services/assessmentService';

export interface VerifiedLabField {
  id: string;
  name: string;
  category: string;
  value: string;
  unit: string;
  refRange: string;
  status: DatabaseResultStatus;
  displayStatus: 'Normal' | 'High' | 'Low' | 'Needs Review';
  confidence?: number;
  source: 'extracted' | 'user_edited' | 'manual';
  isEdited: boolean;
  requiresReview?: boolean;
}

const CATEGORY_ORDER: { id: string; title: string; icon: keyof typeof Ionicons.glyphMap; color: string; bg: string }[] = [
  { id: 'Hormones', title: 'Hormone Tests', icon: 'water-outline', color: '#F43F7D', bg: '#FDF2F8' },
  { id: 'Metabolic', title: 'Metabolic Tests', icon: 'bar-chart-outline', color: '#EA580C', bg: '#FFF7ED' },
  { id: 'Nutritional', title: 'Nutritional Tests', icon: 'leaf-outline', color: '#16A34A', bg: '#F0FDF4' },
  { id: 'Thyroid', title: 'Thyroid Tests', icon: 'pulse-outline', color: '#8B5CF6', bg: '#F5F3FF' },
  { id: 'CBC', title: 'CBC & Hematology', icon: 'fitness-outline', color: '#0284C7', bg: '#EFF6FF' },
  { id: 'Liver & Renal', title: 'Liver & Renal', icon: 'medkit-outline', color: '#0D9488', bg: '#F0FDFA' },
  { id: 'Other', title: 'Other Extracted Tests', icon: 'document-text-outline', color: '#64748B', bg: '#F8FAFC' },
];

export default function OcrVerifyScreen() {
  const router = useRouter();
  const checkpoint = useRef<LabCheckpoint>({});
  const submitting = useRef(false);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;

  const { pathway } = useAuth();
  const isFemale = pathway !== 'male_hypogonadism' && pathway !== 'male';
  const themeAccent = isFemale ? '#F43F7D' : '#0284C7';

  const { pendingOcrReport, confirmVerifiedLabs, refreshAssessment } = useHealthStore();

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Initialize fields strictly from pending OCR extraction results — ZERO dummy/sample fallbacks!
  const [labItems, setLabItems] = useState<VerifiedLabField[]>(() => {
    if (!pendingOcrReport?.results || pendingOcrReport.results.length === 0) {
      return [];
    }

    return pendingOcrReport.results.map((r, idx) => {
      const valStr = String(r.value ?? '');
      const refRange = r.referenceRange || '';
      const cat = r.category || categorizeTestName(r.testName);
      const evalStatus = evaluateResultStatus(valStr, refRange);
      const displayStatus = mapDbStatusToUiLabel(evalStatus, valStr, refRange);

      return {
        id: r.id || `field_${idx}_${Date.now()}`,
        name: r.testName,
        category: cat,
        value: valStr,
        unit: r.unit || '',
        refRange: refRange,
        status: evalStatus,
        displayStatus: displayStatus,
        ...(typeof r.confidence === 'number' ? { confidence: r.confidence } : {}),
        source: 'extracted',
        isEdited: false,
        requiresReview: r.requiresReview,
      };
    });
  });

  const [activeAccordion, setActiveAccordion] = useState<string | null>('Hormones');

  // Group items by category
  const groupedItems = useMemo(() => {
    const map: Record<string, VerifiedLabField[]> = {};
    CATEGORY_ORDER.forEach((c) => {
      map[c.id] = [];
    });

    labItems.forEach((item) => {
      const cat = map[item.category] ? item.category : 'Other';
      map[cat].push(item);
    });

    return map;
  }, [labItems]);

  const handleUpdateField = useCallback(
    (id: string, updates: Partial<VerifiedLabField>) => {
      setLabItems((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;

          const updatedName = updates.name !== undefined ? updates.name : item.name;
          const updatedVal = updates.value !== undefined ? updates.value : item.value;
          const updatedUnit = updates.unit !== undefined ? updates.unit : item.unit;
          const updatedRange = updates.refRange !== undefined ? updates.refRange : item.refRange;

          const evalStatus = evaluateResultStatus(updatedVal, updatedRange);
          const displayStatus = mapDbStatusToUiLabel(evalStatus, updatedVal, updatedRange);

          return {
            ...item,
            ...updates,
            name: updatedName,
            value: updatedVal,
            unit: updatedUnit,
            refRange: updatedRange,
            status: evalStatus,
            displayStatus: displayStatus,
            isEdited: true,
            source: item.source === 'manual' ? 'manual' : 'user_edited',
          };
        })
      );
    },
    []
  );

  const handleDeleteItem = useCallback((id: string) => {
    setLabItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleAddNewItem = useCallback((defaultCategory: string = 'Hormones') => {
    const newItem: VerifiedLabField = {
      id: `manual_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: 'New Test',
      category: defaultCategory,
      value: '',
      unit: '',
      refRange: '',
      status: 'insufficient_info',
      displayStatus: 'Needs Review',
      source: 'manual',
      isEdited: true,
    };
    setLabItems((prev) => [...prev, newItem]);
    setActiveAccordion(defaultCategory);
  }, []);

  const handleConfirmSave = useCallback(async () => {
    if (submitting.current) return;
    setSaveError(null);

    // Validate valid tests
    const validItems = labItems.filter(
      (item) => item.name.trim().length > 0 && item.value.trim().length > 0
    );

    if (validItems.length === 0) {
      Alert.alert(
        'No Lab Values to Save',
        'Please provide at least one lab test with a test name and numeric result before confirming.'
      );
      return;
    }

    const module = resolveAssessmentPathway(pathway);
    if (!module) { setSaveError('Confirm your profile pathway before saving labs.'); return; }
    submitting.current = true;
    setSaving(true);

    try {
      const allRows: ClinicalLabRow[] = validItems.map((item) => ({
        id: item.id.includes('-') && item.id.length >= 32 ? item.id : generateClientUuid(),
        testName: item.name.trim(),
        category: (item.category as any) || 'Other',
        value: item.value.trim(),
        unit: item.unit.trim(),
        referenceRange: item.refRange.trim(),
        status: item.displayStatus,
        source: item.source,
        confidence: item.confidence,
        userVerified: true,
      }));

      const result = await submitVerifiedLabWorkflow({ rows: allRows, module, reportId: pendingOcrReport?.id, checkpoint: checkpoint.current, persist: confirmVerifiedLabs, refresh: refreshAssessment });
      if (result.assessed) router.push({ pathname: '/(app)/tier-progress', params: result.message ? { notice: result.message } : {} });
      else setSaveError(result.message);
    } catch (err: any) {
      setSaving(false);
      const errMsg = err?.message || 'Failed to save verified report to database. Please try again.';
      setSaveError(errMsg);
      Alert.alert('Verification Save Error', errMsg);
    } finally { submitting.current = false; setSaving(false); }
  }, [labItems, confirmVerifiedLabs, pendingOcrReport?.id, router, pathway, refreshAssessment]);

  const topPad = Math.max(insets.top, 12);
  const bottomPad = Math.max(insets.bottom, 20);

  return (
    <BioPulseBackground style={styles.root}>
      <StatusBar style="dark" backgroundColor="transparent" translucent />

      {/* TOP HEADER */}
      <View style={[styles.topHeader, { paddingTop: topPad }]}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backBtn}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={24} color={BioPulseColors.textPrimary} />
        </Pressable>

        <Text style={styles.headerTitle}>Verify Extracted Values</Text>

        <View style={{ width: 38 }} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPad + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.mainWrapper, isTablet && styles.tabletWrapper]}>
          {/* SUBTITLE */}
          <View style={styles.titleSection}>
            <Text style={styles.subtitleText}>
              Please review the extracted values and make any corrections before saving. Values are not saved until you confirm.
            </Text>
          </View>

          {/* WARNING INFO CALLOUT */}
          <View style={styles.warningCallout}>
            <Ionicons name="information-circle" size={20} color="#F43F7D" style={styles.warningIcon} />
            <Text style={styles.warningText}>
              Review all values carefully. Extracted data is preliminary and unverified until confirmed by you.
            </Text>
          </View>

          {/* PERSISTENCE ERROR CALLOUT (IF FAILED) */}
          {saveError ? (
            <View style={styles.errorCallout}>
              <Ionicons name="alert-circle" size={20} color="#DC2626" style={styles.warningIcon} />
              <View style={{ flex: 1 }}>
                <Text style={styles.errorCalloutTitle}>Save Failed</Text>
                <Text style={styles.errorCalloutText}>{saveError}</Text>
              </View>
            </View>
          ) : null}

          {/* EMPTY STATE IF ZERO RESULTS EXTRACTED */}
          {labItems.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="document-text-outline" size={48} color="#94A3B8" style={{ marginBottom: 12 }} />
              <Text style={styles.emptyTitle}>No Test Values Detected</Text>
              <Text style={styles.emptySubtitle}>
                The OCR parser did not detect structured clinical tests in this document. You can add tests manually or upload a clearer scan.
              </Text>
              <View style={styles.emptyActionsRow}>
                <Pressable
                  onPress={() => router.push('/(app)/ocr-upload')}
                  style={[styles.emptyActionBtn, { borderColor: themeAccent }]}
                >
                  <Ionicons name="cloud-upload-outline" size={16} color={themeAccent} style={{ marginRight: 6 }} />
                  <Text style={[styles.emptyActionText, { color: themeAccent }]}>Upload New Document</Text>
                </Pressable>
                <Pressable
                  onPress={() => handleAddNewItem('Hormones')}
                  style={[styles.emptyActionBtn, { backgroundColor: themeAccent, borderColor: themeAccent }]}
                >
                  <Ionicons name="add" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
                  <Text style={[styles.emptyActionText, { color: '#FFFFFF' }]}>Add Test Item</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            /* ACCORDION SECTIONS */
            <View style={styles.accordionContainer}>
              {CATEGORY_ORDER.map((cat) => {
                const items = groupedItems[cat.id] || [];
                const isExpanded = activeAccordion === cat.id;

                return (
                  <View key={cat.id} style={styles.sectionCard}>
                    <Pressable
                      onPress={() =>
                        setActiveAccordion((prev) => (prev === cat.id ? null : cat.id))
                      }
                      style={styles.sectionHeaderRow}
                    >
                      <View style={styles.sectionHeaderLeft}>
                        <View style={[styles.sectionIconBox, { backgroundColor: cat.bg }]}>
                          <Ionicons name={cat.icon} size={18} color={cat.color} />
                        </View>
                        <Text style={styles.sectionTitle}>{cat.title}</Text>
                        {items.length > 0 && (
                          <View style={styles.countBadge}>
                            <Text style={styles.countBadgeText}>{items.length}</Text>
                          </View>
                        )}
                      </View>
                      <Ionicons
                        name={isExpanded ? 'chevron-up' : 'chevron-down'}
                        size={18}
                        color="#94A3B8"
                      />
                    </Pressable>

                    {isExpanded && (
                      <View style={styles.sectionBody}>
                        {items.length === 0 ? (
                          <View style={styles.emptyCategoryNotice}>
                            <Text style={styles.emptyCategoryText}>No tests detected in this category.</Text>
                            <Pressable
                              onPress={() => handleAddNewItem(cat.id)}
                              style={styles.addCategoryTestBtn}
                            >
                              <Ionicons name="add-circle-outline" size={16} color={themeAccent} style={{ marginRight: 4 }} />
                              <Text style={[styles.addCategoryTestText, { color: themeAccent }]}>Add Test</Text>
                            </Pressable>
                          </View>
                        ) : (
                          items.map((item) => {
                            const isHigh = item.displayStatus === 'High';
                            const isLow = item.displayStatus === 'Low';
                            const isNormal = item.displayStatus === 'Normal';

                            return (
                              <View key={item.id} style={styles.testCard}>
                                {/* Top Row: Name + Badges + Delete */}
                                <View style={styles.testCardHeader}>
                                  <View style={styles.testTitleWrap}>
                                    <TextInput
                                      style={styles.testNameInput}
                                      value={item.name}
                                      onChangeText={(text) => handleUpdateField(item.id, { name: text })}
                                      placeholder="Test Name"
                                    />
                                    {/* Source badge */}
                                    <View
                                      style={[
                                        styles.sourceBadge,
                                        item.source === 'user_edited'
                                          ? styles.sourceBadgeEdited
                                          : item.source === 'manual'
                                          ? styles.sourceBadgeManual
                                          : styles.sourceBadgeExtracted,
                                      ]}
                                    >
                                      <Text style={styles.sourceBadgeText}>
                                        {item.source === 'user_edited'
                                          ? 'Edited'
                                          : item.source === 'manual'
                                          ? 'Manual'
                                         : item.confidence !== undefined
                                         ? `OCR (${Math.round(item.confidence * 100)}%)`
                                         : 'OCR'}
                                      </Text>
                                    </View>
                                  </View>

                                  <Pressable
                                    onPress={() => handleDeleteItem(item.id)}
                                    style={styles.deleteBtn}
                                    hitSlop={8}
                                    accessibilityLabel="Delete item"
                                  >
                                    <Ionicons name="trash-outline" size={16} color="#94A3B8" />
                                  </Pressable>
                                </View>

                                {/* Middle Row: Value Input + Unit Input + Status Tag */}
                                <View style={styles.testValueRow}>
                                  <View style={styles.inputGroup}>
                                    <Text style={styles.inputLabel}>Value</Text>
                                    <TextInput
                                      style={styles.numericInput}
                                      keyboardType="decimal-pad"
                                      value={item.value}
                                      onChangeText={(val) => handleUpdateField(item.id, { value: val })}
                                      placeholder="0.0"
                                    />
                                  </View>

                                  <View style={styles.inputGroupUnit}>
                                    <Text style={styles.inputLabel}>Unit</Text>
                                    <TextInput
                                      style={styles.unitInput}
                                      value={item.unit}
                                      onChangeText={(val) => handleUpdateField(item.id, { unit: val })}
                                      placeholder="Unit"
                                    />
                                  </View>

                                  <View style={styles.statusBadgeWrap}>
                                    <Text style={styles.inputLabel}>Interpretation</Text>
                                    <View
                                      style={[
                                        styles.statusPill,
                                        isNormal && styles.statusPillNormal,
                                        isHigh && styles.statusPillHigh,
                                        isLow && styles.statusPillLow,
                                        !isNormal && !isHigh && !isLow && styles.statusPillReview,
                                      ]}
                                    >
                                      <Text
                                        style={[
                                          styles.statusPillText,
                                          isNormal && styles.statusTextNormal,
                                          isHigh && styles.statusTextHigh,
                                          isLow && styles.statusTextLow,
                                          !isNormal && !isHigh && !isLow && styles.statusTextReview,
                                        ]}
                                      >
                                        {item.displayStatus}
                                      </Text>
                                    </View>
                                  </View>
                                </View>

                                {/* Bottom Row: Reference Range Input */}
                                <View style={styles.refRangeRow}>
                                  <Text style={styles.refRangeLabel}>Reference Interval:</Text>
                                  <TextInput
                                    style={styles.refRangeInput}
                                    value={item.refRange}
                                    onChangeText={(val) => handleUpdateField(item.id, { refRange: val })}
                                    placeholder="e.g. 2.4 - 12.6"
                                  />
                                </View>
                              </View>
                            );
                          })
                        )}

                        {items.length > 0 && (
                          <Pressable
                            onPress={() => handleAddNewItem(cat.id)}
                            style={styles.addItemRowBtn}
                          >
                            <Ionicons name="add" size={16} color={themeAccent} style={{ marginRight: 4 }} />
                            <Text style={[styles.addItemRowText, { color: themeAccent }]}>
                              Add another {cat.title.toLowerCase().replace(' tests', '')}
                            </Text>
                          </Pressable>
                        )}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}

          {/* CONFIRM & SAVE CTA */}
          <View style={styles.ctaWrapper}>
            <BioPulseButton
              title={saving ? 'Persisting Verified Labs...' : 'Confirm & Save Verified Labs'}
              onPress={handleConfirmSave}
              disabled={saving || labItems.length === 0}
              style={[
                styles.confirmBtn,
                { backgroundColor: themeAccent },
                (saving || labItems.length === 0) && { opacity: 0.6 },
              ]}
            />
          </View>
        </View>
      </ScrollView>
    </BioPulseBackground>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#073B72',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 12,
    alignItems: 'center',
  },
  mainWrapper: {
    width: '100%',
  },
  tabletWrapper: {
    maxWidth: 680,
  },
  titleSection: {
    marginBottom: 12,
  },
  subtitleText: {
    fontSize: 13,
    color: '#64748B',
    lineHeight: 18,
  },
  warningCallout: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FDF2F8',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#FCE7F3',
  },
  warningIcon: {
    marginRight: 10,
  },
  warningText: {
    flex: 1,
    fontSize: 12,
    color: '#BE185D',
    lineHeight: 16,
    fontWeight: '500',
  },
  errorCallout: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FEF2F2',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#FCA5A5',
  },
  errorCalloutTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#991B1B',
    marginBottom: 2,
  },
  errorCalloutText: {
    fontSize: 12,
    color: '#B91C1C',
    lineHeight: 16,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginVertical: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 20,
  },
  emptyActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'center',
  },
  emptyActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  emptyActionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  accordionContainer: {
    gap: 12,
    marginBottom: 24,
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  sectionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  sectionIconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  countBadge: {
    backgroundColor: '#F1F5F9',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginLeft: 8,
  },
  countBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  sectionBody: {
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 10,
  },
  emptyCategoryNotice: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  emptyCategoryText: {
    fontSize: 12,
    color: '#94A3B8',
    marginBottom: 8,
  },
  addCategoryTestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  addCategoryTestText: {
    fontSize: 12,
    fontWeight: '600',
  },
  testCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  testCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  testTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 8,
  },
  testNameInput: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    flex: 1,
    paddingVertical: 2,
  },
  sourceBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  sourceBadgeExtracted: {
    backgroundColor: '#E0F2FE',
  },
  sourceBadgeEdited: {
    backgroundColor: '#F3E8FF',
  },
  sourceBadgeManual: {
    backgroundColor: '#F1F5F9',
  },
  sourceBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#0369A1',
  },
  deleteBtn: {
    padding: 4,
  },
  testValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  inputGroup: {
    flex: 2,
  },
  inputGroupUnit: {
    flex: 1.5,
  },
  inputLabel: {
    fontSize: 10,
    color: '#64748B',
    marginBottom: 2,
    fontWeight: '500',
  },
  numericInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
  },
  unitInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 12,
    color: '#475569',
  },
  statusBadgeWrap: {
    flex: 2,
    alignItems: 'flex-start',
  },
  statusPill: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  statusPillNormal: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  statusPillHigh: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  statusPillLow: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  statusPillReview: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statusTextNormal: {
    color: '#059669',
  },
  statusTextHigh: {
    color: '#DC2626',
  },
  statusTextLow: {
    color: '#2563EB',
  },
  statusTextReview: {
    color: '#D97706',
  },
  refRangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  refRangeLabel: {
    fontSize: 11,
    color: '#94A3B8',
    marginRight: 6,
  },
  refRangeInput: {
    fontSize: 11,
    color: '#475569',
    flex: 1,
    paddingVertical: 2,
  },
  addItemRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    marginTop: 4,
  },
  addItemRowText: {
    fontSize: 12,
    fontWeight: '600',
  },
  ctaWrapper: {
    marginTop: 8,
    width: '100%',
  },
  confirmBtn: {
    borderRadius: 14,
    height: 52,
  },
});
