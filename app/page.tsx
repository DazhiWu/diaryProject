"use client"

import { useEffect, useState } from 'react'

import { AnonymousMessageBoard } from '@/components/anonymous-message-board'
import { CalendarView } from '@/components/calendar-view'
import { DiaryAppShell } from '@/components/diary-app-shell'
import { DiaryDetail } from '@/components/diary-detail'
import DiaryDownloader from '@/components/diary-downloader'
import { DiaryEntry as DiaryEntryComponent } from '@/components/diary-entry'
import { DiaryList } from '@/components/diary-list'
import { MessageBoard } from '@/components/message-board'
import { KnowledgeBase } from '@/components/knowledge-base'
import { Pagination } from '@/components/pagination'
import { Spinner } from '@/components/ui/spinner'
import YearlySummary from '@/components/yearly-summary'
import { AuthContext, useSession } from '@/hooks/useAuth'
import { useDiaryController } from '@/hooks/useDiaryController'

export default function DiaryApp() {
  const auth = useSession()
  return <AuthContext.Provider value={auth}><DiaryContent /></AuthContext.Provider>
}

function DiaryContent() {
  const controller = useDiaryController()
  const [detailReturnView, setDetailReturnView] = useState<'list' | 'knowledge'>('list')
  const [knowledgeMounted, setKnowledgeMounted] = useState(false)
  const {
    auth, isGuest, entries, allEntries, entriesPerPage, totalEntriesCount, totalPages,
    view, setView, searchQuery, setSearchQuery, selectedDate, setSelectedDate, selectedEntry, setSelectedEntry,
    loading, currentPage, setCurrentPage, currentCalendarDate, setCurrentCalendarDate,
    saveEntry, deleteEntry, navigateToEntry, openEntryById, selectCalendarDate, mergeEntry, navigation,
  } = controller

  useEffect(() => {
    if (view === 'knowledge') setKnowledgeMounted(true)
  }, [view])

  async function openKnowledgeDiary(sourceId: number) {
    setDetailReturnView('knowledge')
    await openEntryById(sourceId)
  }

  return (
    <DiaryAppShell
      isAdmin={auth.isAdmin}
      isGuest={isGuest}
      onClearSearch={() => { setSearchQuery(''); setSelectedDate(null) }}
      searchQuery={searchQuery}
      setSearchQuery={setSearchQuery}
      setView={setView}
      view={view}
    >
      {auth.isAdmin && (knowledgeMounted || view === 'knowledge') && (
        <div hidden={view !== 'knowledge'}>
          <KnowledgeBase onOpenDiary={openKnowledgeDiary} />
        </div>
      )}
      {view === 'knowledge' ? null : loading ? (
        <div className="flex items-center justify-center py-12"><Spinner className="mr-2 h-6 w-6" /><span className="text-muted-foreground">正在加载日记...</span></div>
      ) : view === 'new' ? (
        <DiaryEntryComponent
          entry={selectedDate ? { id: 0, date: selectedDate, subtitle: '', content: '', images: [], imagePaths: [], modifiedAt: new Date() } : undefined}
          onSave={saveEntry}
          onCancel={() => { setSelectedDate(null); setView('list') }}
        />
      ) : view === 'edit' && selectedEntry ? (
        <DiaryEntryComponent entry={selectedEntry} onSave={saveEntry} onCancel={() => setView('detail')} />
      ) : view === 'detail' && selectedEntry ? (
        <DiaryDetail
          entry={selectedEntry}
          onBack={() => setView(detailReturnView)}
          onDelete={deleteEntry}
          onEdit={(entry) => { setSelectedEntry(entry); setView('edit') }}
          onUpdateEntry={mergeEntry}
          previousEntry={navigation.previous}
          nextEntry={navigation.next}
          onNavigateToEntry={navigateToEntry}
        />
      ) : view === 'list' ? (
        <>
          <DiaryList
            entries={entries}
            onViewDetail={(entry) => { setDetailReturnView('list'); setSelectedEntry(entry); setView('detail') }}
            onDelete={deleteEntry}
            onNewEntry={() => setView('new')}
            emptyMessage={searchQuery ? 'No entries found matching your search.' : 'No diary entries yet. Start writing your first entry!'}
          />
          {totalEntriesCount > 0 && <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} totalEntries={totalEntriesCount} entriesPerPage={entriesPerPage} />}
        </>
      ) : view === 'calendar' ? (
        <CalendarView
          entries={allEntries.length > 0 ? allEntries : entries}
          currentDate={currentCalendarDate}
          onDateChange={setCurrentCalendarDate}
          onDateSelect={(date) => {
            setDetailReturnView('list')
            void selectCalendarDate(date)
          }}
        />
      ) : view === 'download' ? (
        <DiaryDownloader />
      ) : view === 'yearly-summary' ? (
        <YearlySummary onBack={() => setView('list')} />
      ) : view === 'message-board' ? (
        <MessageBoard />
      ) : view === 'anonymous-message-board' ? (
        <AnonymousMessageBoard />
      ) : (
        <div className="text-center py-12 text-muted-foreground">未知视图</div>
      )}
    </DiaryAppShell>
  )
}
